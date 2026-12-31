import { Logo } from './Logo';
import { DriveInfo, Opt, WelcomeFrame, WelcomeLinks, icons } from './Welcome';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { LocalVaultStorage, RemoteVaultStorage, RemoteFileInfo } from 'sanduq-sync/src/syncTypes';
import type { GoogleAuthReason, GooglePrompt } from './google/GoogleAuth';
import { GoogleAuthError } from './google/GoogleAuth';
import { strings } from './strings';
import { NewPasswordFields, newPasswordOk, noSaveProps, useRefocus } from './PasswordFields';
import { RecoverScreen } from './Recover';
import { RecoveryKit } from './main/RecoveryKit';
import type { VaultSession } from './main/Rotation';
import { MainScreen } from './main/MainScreen';
import { Confirm } from './main/Editor';
import { SIGNED_OUT_EVENT } from './google/desktopAuth';
import { lookupAccount } from './google/account';
import type { TransferPort } from './main/Transfer';
import { openCrossTabLock } from './main/crossTabLock';
import { reasonText, useAutoLock, type LockReason } from './main/useAutoLock';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { refreshIcons } from 'sanduq-sync/src/siteIcons';
import { desktopSecure, desktopSiteIcon, isDesktopLockReason } from './desktopSecure';
import type { Generate } from './main/Editor';
import { desktopVaultFile } from './sync/electronLocalStorage';
import { FallbackLocalStorage, adoptRemote } from './sync/kvLocalStorage';
import { SyncController, workerOpener, type EnginePort } from './sync/SyncController';
import { VaultOpenError, type VaultService } from './vault/vaultService';
import { compareVersion, restoreFromVersion } from 'sanduq-core/src/restore';
import { isNewerFormat } from 'sanduq-sync/src/SyncEngine';
import { RecoverFromVersion, type VersionsPort } from './main/Versions';

export { MIN_MASTER_PASSWORD_LENGTH } from './PasswordFields';
const SLOW_KDF_HINT_MS = 1500;

export interface AuthPort {
  signIn(prompt?: GooglePrompt): Promise<void>;
  cancel(): void;
  /** Electron only: false when the refresh token is not saved (no safeStorage). */
  persistent?: boolean | null;
  /** Electron only: forget the Google session (Settings). */
  signOut?(): Promise<void>;
  /** Browser: forget the current Google account so the next sign-in offers the account picker (lock screen «Сменить»). */
  forget?(): void;
  /** Token for the account lookup in Settings; rejects when Google is not connected. */
  getAccessToken?(): Promise<string>;
}

export interface FlowDeps {
  auth: AuthPort | null;
  remote: RemoteVaultStorage;
  vaults: VaultService;
  /** Encrypted copy in this browser (IndexedDB): only the vault file and the sync state. */
  local: LocalVaultStorage;
  /** SyncEngine over `remote` + `local`; every save and sync goes through it. */
  engine: EnginePort;
  generate: Generate;
  /** Browser (not Electron): the vault comes only from Drive; the encrypted copy lives while edits are unsent. */
  driveOnly?: boolean;
  /** Electron: the local `.sanduq` file is the vault; Google is optional and connected later (UI.md 5.12, SYNC.md). */
  offlineFirst?: boolean;
}

type Stage =
  | { name: 'signed-out'; status: 'idle' | 'waiting' | GoogleAuthReason }
  | { name: 'searching' }
  | { name: 'search-failed' }
  | { name: 'create' }
  // Electron without a local file: create / open a file / take the vault from Drive. `ready` false while the file is being looked up.
  | { name: 'start'; ready: boolean; status: 'idle' | 'waiting' | 'no-drive-vault' | 'failed' | 'file-exists' | GoogleAuthReason }
  // Electron: Drive holds a vault; nothing is downloaded before the user confirms.
  | { name: 'drive-found'; info: RemoteFileInfo; busy: boolean; failed: boolean }
  // `info` null: Drive was not reachable, the vault is opened from the browser copy. `adopt`: json comes from Drive, save it locally.
  // `fromDrive`: json is the Drive file itself (no local copy), so a broken file can be recovered from its past versions.
  | { name: 'unlock'; json: string; info: RemoteFileInfo | null; adopt: boolean; fromDrive?: boolean }
  // «Забыли пароль?»: same file as the unlock stage it came from.
  | { name: 'recover'; json: string; info: RemoteFileInfo | null; adopt: boolean; fromDrive?: boolean }
  // The Drive file is broken and there is no local copy: open one of its past versions.
  | { name: 'versions'; back: Stage }
  | { name: 'open'; vault: Vault };

export function VaultFlow({ deps, settings = DEFAULT_SETTINGS, onSession }: { deps: FlowDeps; settings?: Settings; /** The open vault's Settings handle (null while locked). */ onSession?: (s: VaultSession | null) => void }) {
  const { auth, remote, vaults, local, engine } = deps;
  const driveOnly = deps.driveOnly === true;
  const offlineFirst = deps.offlineFirst === true;
  const [stage, setStage] = useState<Stage>(offlineFirst ? { name: 'start', ready: false, status: 'idle' } : { name: 'signed-out', status: 'idle' });
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [hasLocal, setHasLocal] = useState(false);
  // The key lives in the Vault object in tab memory only (SECURITY.md §4.2).

  useEffect(() => {
    local.read().then((j) => setHasLocal(j !== null), () => undefined);
  }, [local]);

  // Electron: window close with no open vault has nothing to flush (an open vault answers in OpenVault).
  const stageName = useRef(stage.name);
  stageName.current = stage.name;
  useEffect(() => desktopSecure()?.onLock((r) => {
    if (r === 'close' && stageName.current !== 'open') void desktopSecure()?.quit();
  }), []);

  /** Electron start and every lock: a local file unlocks directly (no Google); no file shows the start screen. */
  function startOffline() {
    setStage({ name: 'start', ready: false, status: 'idle' });
    local.read().catch(() => null).then((json) =>
      setStage(json !== null ? { name: 'unlock', json, info: null, adopt: false } : { name: 'start', ready: true, status: 'idle' }));
  }
  useEffect(() => { if (offlineFirst) startOffline(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The Google window can be closed or hidden behind the browser without us noticing (GoogleAuth: COOP), so the sign-in buttons stay
  // clickable while waiting: a new click opens a fresh window and the superseded attempt's late «cancelled» is ignored by this counter.
  const attempt = useRef(0);
  /** After «Сменить» on the browser lock screen the next sign-in shows Google's account picker. */
  const pickAccount = useRef(false);
  /** Browser lock screen «Сменить»: another Google account (another Drive). Unsent edits in the browser copy belong to the
   *  current vault — switching would strand them, so it is refused until they are uploaded (open the vault, let it sync). */
  async function switchAccount(): Promise<string | null> {
    if ((await local.read().catch(() => null)) !== null) return strings.switchUnsent;
    auth?.forget?.();
    pickAccount.current = true;
    setLockedReason(null);
    setStage({ name: 'signed-out', status: 'idle' });
    return null;
  }
  /** «Взять из Google Drive»: sign in, then only look; the download waits for the user's confirmation. */
  function takeFromDrive() {
    if (!auth) return;
    const n = ++attempt.current;
    setStage({ name: 'start', ready: true, status: 'waiting' });
    const fail = (e: unknown) => n === attempt.current && setStage({ name: 'start', ready: true, status: e instanceof GoogleAuthError ? e.reason : 'failed' });
    auth.signIn().then(() => remote.getInfo()).then(
      (info) => n === attempt.current && setStage(info === null ? { name: 'start', ready: true, status: 'no-drive-vault' } : { name: 'drive-found', info, busy: false, failed: false }),
      fail,
    );
  }
  function confirmDrive(info: RemoteFileInfo) {
    setStage({ name: 'drive-found', info, busy: true, failed: false });
    remote.download().then(
      ({ json, info: got }) => setStage({ name: 'unlock', json, info: got, adopt: true, fromDrive: true }),
      () => setStage({ name: 'drive-found', info, busy: false, failed: true }),
    );
  }

  /** The browser copy is the newest state (it may hold edits not yet uploaded), so it wins; sync merges Drive into it after unlock. */
  function search() {
    if (offlineFirst) return startOffline();
    setStage({ name: 'searching' });
    (async () => {
      if (driveOnly) {
        // Browser: no offline work. Drive must answer first; a pending copy (unsent edits, or the old browser copy) wins and is synced after unlock.
        const info = await remote.getInfo();
        const pending = await local.read().catch(() => null);
        if (pending !== null) return setStage({ name: 'unlock', json: pending, info, adopt: false });
        const json = info === null ? null : await engine.downloadRemote();
        if (json === null || info === null) return setStage({ name: 'create' });
        return setStage({ name: 'unlock', json, info, adopt: false, fromDrive: true });
      }
      const localJson = await local.read().catch(() => null);
      try {
        const info = await remote.getInfo();
        if (localJson !== null) return setStage({ name: 'unlock', json: localJson, info, adopt: false });
        if (info === null) return setStage({ name: 'create' });
        const { json } = await remote.download();
        setStage({ name: 'unlock', json, info, adopt: true, fromDrive: true });
      } catch (e) {
        // Drive is unavailable (offline, session over): the vault still opens from the browser copy.
        if (localJson !== null) return setStage({ name: 'unlock', json: localJson, info: null, adopt: false });
        throw e;
      }
    })().catch((e: unknown) =>
      setStage(e instanceof GoogleAuthError ? { name: 'signed-out', status: e.reason } : { name: 'search-failed' }),
    );
  }

  function openLocal() {
    local.read().then(
      (json) => json !== null && setStage({ name: 'unlock', json, info: null, adopt: false }),
      () => undefined,
    );
  }

  function signIn() {
    if (!auth) return;
    const retry = stage.name === 'signed-out' && stage.status === 'scope-denied' ? 'consent' : pickAccount.current ? 'select_account' : undefined;
    pickAccount.current = false;
    const n = ++attempt.current;
    setStage({ name: 'signed-out', status: 'waiting' });
    // The popup opens synchronously inside signIn(), i.e. inside the click.
    auth.signIn(retry).then(() => n === attempt.current && search(), (e: unknown) =>
      n === attempt.current && setStage({ name: 'signed-out', status: e instanceof GoogleAuthError ? e.reason : 'invalid-token' }),
    );
  }

  /** Drop every React reference to entries first, then wipe the key once the browser copy has all edits. */
  function lockNow(vault: Vault, reason: LockReason, flushed: Promise<void>, draftLost = false) {
    const apply = () => {
      setLockedReason([reasonText(reason, settings.autoLockMin), draftLost ? strings.lockedDraftLost : null].filter(Boolean).join(' ') || null);
      search();
    };
    // pagehide: the DOM must be clean synchronously, the bfcache snapshot is taken right after the event.
    if (reason === 'pagehide') flushSync(apply);
    else apply();
    if (window.location.hash === '#/settings') window.location.hash = '#/';
    void flushed.finally(() => vault.lock());
  }
  /** «Выйти» on the main screen: lock, let the pending upload finish, then forget the Google session. */
  function signOutNow(vault: Vault, flushed: Promise<void>) {
    if (window.location.hash === '#/settings') window.location.hash = '#/';
    setStage({ name: 'searching' });
    void flushed.finally(async () => {
      vault.lock();
      // Browser: unsent edits in this browser's copy belong to this account; signing out would strand them (as «Сменить»).
      if (driveOnly && (await local.read().catch(() => null)) !== null) { setLockedReason(strings.signOutUnsent); return search(); }
      await auth?.signOut?.().catch(() => undefined);
      pickAccount.current = true;
      setLockedReason(null);
      if (offlineFirst) startOffline(); else setStage({ name: 'signed-out', status: 'idle' });
    });
  }
  const opened = (vault: Vault) => {
    setLockedReason(null);
    setStage({ name: 'open', vault });
  };

  switch (stage.name) {
    case 'signed-out': {
      const s = stage.status;
      const message =
        !auth ? strings.signInNotConfigured : s === 'idle' ? null : s === 'waiting' ? strings.signInWaiting : strings[`signIn:${s}`];
      return (
        <WelcomeFrame>
          <h1 id="flow-title">{strings.openVaultTitle}</h1>
          <p>{strings.openVaultHint}</p>
          <div className="opts">
            <Opt id="o-signin" icon={icons.cloud} label={strings.signIn} hint={strings.signInHint} primary disabled={!auth} onClick={signIn} />
          </div>
          <DriveInfo /><WelcomeLinks />
          {s === 'waiting' && (
            <button type="button" onClick={() => auth?.cancel()}>
              {strings.cancel}
            </button>
          )}
          {hasLocal && !driveOnly && s !== 'waiting' &&<button type="button" onClick={openLocal}>{desktopVaultFile() ? strings.openFromFile : strings.openFromBrowser}</button>}
          <p role="status">{message}</p>
        </WelcomeFrame>
      );
    }
    case 'start': {
      const s = stage.status;
      const message = s === 'idle' ? null : s === 'waiting' ? strings.signInWaiting : s === 'no-drive-vault' ? strings.noDriveVault : s === 'failed' ? strings.searchFailed : s === 'file-exists' ? strings.createFileExists : strings[`signIn:${s}`];
      const vaultFile = desktopVaultFile();
      // Electron: the user picks where the new vault goes before creating it (a file already there is opened, never replaced).
      const createHere = () => vaultFile?.chooseNew
        ? void vaultFile.chooseNew().then((r) => r === true ? setStage({ name: 'create' }) : r === 'exists' && setStage({ name: 'start', ready: true, status: 'file-exists' }), () => undefined)
        : setStage({ name: 'create' });
      return (
        <WelcomeFrame busy={!stage.ready}>
          <h1 id="flow-title">{strings.startTitle}</h1>
          <p>{strings.startHint}</p>
          {stage.ready && <>
            <div className="opts">
              <Opt id="o-create" icon={icons.desktop} label={strings.createLocal} hint={strings.createLocalHint} primary disabled={s === 'waiting'} onClick={createHere} />
              {vaultFile && <Opt id="o-open" icon={icons.file} label={strings.openFileDots} hint={strings.openFileHint} disabled={s === 'waiting'} onClick={() => void vaultFile.open().then((ok) => ok && startOffline(), () => undefined)} />}
              <Opt id="o-drive" icon={icons.cloud} label={strings.takeFromDrive} hint={strings.takeFromDriveHint} disabled={!auth} onClick={takeFromDrive} />
            </div>
            <DriveInfo /><WelcomeLinks />
            {s === 'waiting' && <button type="button" onClick={() => auth?.cancel()}>{strings.cancel}</button>}
          </>}
          <p role="status">{!auth && stage.ready ? strings.signInNotConfigured : message}</p>
        </WelcomeFrame>
      );
    }
    case 'drive-found':
      return (
        <section className="card" aria-labelledby="flow-title">
          <h1 id="flow-title">{strings.driveFoundTitle}</h1>
          <p>{strings.driveFoundText(new Date(stage.info.modifiedTime))}</p>
          {stage.failed && <p role="alert">{strings.searchFailed}</p>}
          <button type="button" className="primary" disabled={stage.busy} onClick={() => confirmDrive(stage.info)}>{strings.driveDownload}</button>
          <button type="button" disabled={stage.busy} onClick={() => setStage({ name: 'start', ready: true, status: 'idle' })}>{strings.cancel}</button>
        </section>
      );
    case 'searching':
      return (
        <section className="card" aria-busy="true">
          <p role="status">{strings.searching}</p>
        </section>
      );
    case 'search-failed':
      return (
        <section className="card">
          <p role="alert">{driveOnly ? strings.webOffline : strings.searchFailed}</p>
          <button type="button" className="primary" onClick={search}>{strings.retry}</button>
        </section>
      );
    case 'create':
      return <CreateScreen remote={remote} local={local} vaults={vaults} driveOnly={driveOnly} offline={offlineFirst} onDone={opened} />;
    case 'unlock':
      return (
        <UnlockScreen
          auth={auth}
          info={stage.info}
          reason={lockedReason}
          onSwitch={!offlineFirst ? (auth?.forget && stage.info ? switchAccount : undefined) : desktopVaultFile() && stage.info === null
            ? () => void desktopVaultFile()?.open().then((ok) => ok && startOffline(), () => undefined)
            : () => setStage({ name: 'start', ready: true, status: 'idle' })}
          open={async (password) => {
            const vault = await vaults.open(stage.json, password);
            // First visit in this browser: the file from Drive becomes the local copy (nothing to upload).
            if (stage.adopt && stage.info) await adoptRemote(local, stage.json, stage.info).catch(() => undefined);
            return vault;
          }}
          onDone={opened}
          onForgot={() => setStage({ ...stage, name: 'recover' })}
          onVersions={stage.fromDrive && !isNewerFormat(stage.json) ? () => setStage({ name: 'versions', back: stage }) : undefined}
        />
      );
    case 'versions':
      return (
        <RecoverFromVersion onBack={() => setStage(stage.back)}
          port={{ list: () => engine.listVersions(), open: (v, password) => engine.openVersion(null, v, password, undefined, workerOpener(vaults)) }}
          onOpened={async (vault, version) => {
            await engine.adoptVersion(vault, version);
            opened(vault);
          }} />
      );
    case 'recover':
      return (
        <RecoverScreen vaults={vaults} json={stage.json} drive={!offlineFirst || stage.info !== null}
          onBack={() => setStage({ ...stage, name: 'unlock' })}
          onDone={async (vault, purge) => {
            // The Drive file becomes the browser copy first, then the rotated vault goes over it (dirty) and the sync uploads it.
            if (stage.adopt && stage.info) await adoptRemote(local, stage.json, stage.info).catch(() => undefined);
            await engine.saveRotated(vault, purge);
            opened(vault);
          }} />
      );
    case 'open':
      // Lock: drop the entries from React, flush pending saves, wipe the key, back to the unlock screen.
      return <OpenVault vault={stage.vault} deps={deps} settings={settings} onLock={(r, flushed, draftLost, signOut) => (signOut ? signOutNow(stage.vault, flushed) : lockNow(stage.vault, r, flushed, draftLost))}
        onReplace={(v) => setStage({ name: 'open', vault: v })} onSession={onSession} />;
  }
}

function OpenVault({ vault, deps, settings, onLock, onReplace, onSession }: { vault: Vault; deps: FlowDeps; settings: Settings; onLock: (r: LockReason, flushed: Promise<void>, draftLost: boolean, signOut?: boolean) => void; onReplace: (v: Vault) => void; onSession?: (s: VaultSession | null) => void }) {
  const { auth, engine, generate } = deps;
  const controller = useMemo(() => new SyncController(engine, auth ? { signIn: () => auth.signIn() } : null, Date.now, deps.vaults, deps.driveOnly === true), [engine, auth, deps.vaults, deps.driveOnly]);
  const draftDirty = useRef(false);
  const crossTab = useRef<ReturnType<typeof openCrossTabLock> | null>(null);
  const locked = useRef(false);
  const lock = (r: LockReason, signOut = false) => {
    if (locked.current) return;
    locked.current = true;
    if (r !== 'otherTab') crossTab.current?.post();
    const flushed = controller.flush();
    if (r === 'close') void flushed.finally(() => desktopSecure()?.quit()); // window button: lock, then exit
    controller.stop();
    onLock(r, flushed, draftDirty.current, signOut);
  };
  const lockRef = useRef(lock);
  lockRef.current = lock;
  useEffect(() => {
    const ch = openCrossTabLock(() => lockRef.current('otherTab'));
    crossTab.current = ch;
    return () => { crossTab.current = null; ch.close(); };
  }, []);
  const secure = desktopSecure();
  const lockOnMinimize = useRef(settings.lockOnMinimize);
  lockOnMinimize.current = settings.lockOnMinimize;
  const lockOnSleep = useRef(settings.lockOnSleep);
  lockOnSleep.current = settings.lockOnSleep;
  // Window button with an unsaved draft: ask first. main stops its forced-quit timer while the question is open.
  const [closeAsk, setCloseAsk] = useState(false);
  const asking = useRef(false);
  // Locked (idle, screen, sleep) while asking: the question is gone, so main must accept the next close again.
  useEffect(() => () => { if (asking.current) void desktopSecure()?.closeCancel(); }, []);
  useEffect(() => desktopSecure()?.onLock((r) => {
    if (r === 'close' && draftDirty.current) {
      asking.current = true;
      setCloseAsk(true);
      void desktopSecure()?.closePending();
    } else if (r === 'tray') lockRef.current('manual');
    else if (isDesktopLockReason(r) && (r !== 'minimize' || lockOnMinimize.current) && ((r !== 'screen' && r !== 'sleep') || lockOnSleep.current)) lockRef.current(r);
  }), []);
  useEffect(() => {
    const on = () => controller.signedOut();
    window.addEventListener(SIGNED_OUT_EVENT, on);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, on);
  }, [controller]);
  // Electron: a minimised window is "hidden" to the page; minimising locks only via the setting, not by the hidden timer.
  // 0 («Только при перезапуске») is a desktop choice; the browser keeps an inactivity lock.
  const idleMin = settings.autoLockMin || (secure ? 0 : DEFAULT_SETTINGS.autoLockMin);
  const autoLock = useAutoLock({ inactivityMin: idleMin, hiddenSec: secure ? 31_536_000 : settings.hiddenLockSec, onLock: lock });
  const [revision, setRevision] = useState(0);
  // Site icons (ADR 0010): after unlock, a merge, an edit or switching the setting on.
  const iconsOn = useRef(settings.siteIcons);
  iconsOn.current = settings.siteIcons;
  const loadIcons = () => {
    const load = desktopSiteIcon();
    if (load) void refreshIcons(vault, load, () => iconsOn.current && !locked.current).then(async (changed) => {
      if (!changed) return;
      setRevision((r) => r + 1);
      await controller.saveLocal();
    }).catch(() => undefined); // not written: the icons stay in memory and go with the next save
  };
  useEffect(loadIcons, [vault, revision, settings.siteIcons]); // eslint-disable-line react-hooks/exhaustive-deps
  const vaultFile = desktopVaultFile();
  const [filePath, setFilePath] = useState<string | null>(null);
  useEffect(() => { void vaultFile?.path().then(setFilePath, () => undefined); }, [vaultFile]);
  const transfer = useMemo<TransferPort>(() => ({
    addFolder: (name, parentId) => vault.addFolder(name, parentId),
    save: () => vault.save(),
    // The worker re-derives the key from the typed password and opens the current file with it; that copy is wiped at once.
    verifyPassword: async (password) => {
      try {
        (await deps.vaults.open(vault.save(), password)).lock();
        return true;
      } catch (e) {
        if (e instanceof VaultOpenError && e.reason === 'wrong-password') return false;
        throw e;
      }
    },
  }), [vault, deps.vaults]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  // Settings acts on the open vault through this handle (rotation: password change, recovery code, Drive revisions).
  const { vaults } = deps;
  // Every edit made here: the browser copy (or the file) first, then the sync.
  const persist = async () => {
    await controller.saveLocal(); // sync is scheduled even when the browser keeps no copy (memory fallback)
    if (!deps.driveOnly && deps.local instanceof FallbackLocalStorage && deps.local.degraded) throw new Error('no browser copy');
  };
  const versions = useMemo<VersionsPort>(() => ({
    list: () => engine.listVersions(),
    open: (v, password) => engine.openVersion(vault, v, password, undefined, workerOpener(vaults)),
    compare: (version) => compareVersion(vault, version),
    restore: async (version, ids) => {
      const n = restoreFromVersion(vault, version, ids);
      setRevision((r) => r + 1);
      await persist();
      return n;
    },
    repair: () => controller.repairRemote(),
  }), [vault, vaults, engine, controller]); // eslint-disable-line react-hooks/exhaustive-deps
  const localOnly = deps.offlineFirst === true && state.indicator === 'authRequired'; // Electron, Google not connected
  useEffect(() => {
    onSession?.({
      hasRecoveryCode: vault.hasRecoveryCode === true,
      drive: !localOnly,
      reconnect: () => controller.reconnect(),
      newCode: () => vaults.newCode(),
      rotate: async (req) => (await vaults.rotate(vault.save(), req)).vault,
      commit: async (next, purge) => {
        await engine.saveRotated(next, purge, vault); // throws: the old vault stays open and unchanged
        await controller.flush();
        vault.lock();
        onReplace(next);
      },
      versions: localOnly ? undefined : versions,
      oldRevisions: () => engine.oldRevisions(),
      deleteOldRevisions: () => engine.deleteOldRevisions(),
      // Settings → «Переместить…»: same as «Файл → Сохранить как…» — flush, then main copies the file and switches to it.
      moveFile: vaultFile ? async () => { await controller.flush(); const ok = await vaultFile.saveAs(); if (ok) setFilePath(await vaultFile.path()); return ok; } : undefined,
    });
    return () => onSession?.(null);
  }, [vault, vaults, engine, controller, localOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    controller.start(vault, () => setRevision((r) => r + 1));
    return () => controller.stop();
  }, [controller, vault]);
  return (
    <>
    <MainScreen vault={vault} generate={generate} revision={revision} clipboardSec={settings.clipboardClearSec}
      lockMsLeft={idleMin > 0 ? autoLock.msLeft : undefined}
      file={vaultFile ? {
        path: filePath,
        // The file is written first, only then main switches to the other one; the lock re-reads the new file.
        open: async () => {
          await controller.flush();
          if (await vaultFile.open()) lockRef.current('manual');
        },
        saveAs: async () => {
          await controller.flush();
          if (await vaultFile.saveAs()) setFilePath(await vaultFile.path());
        },
      } : undefined}
      draftDirty={draftDirty}
      transfer={transfer}
      onLock={() => lock('manual')}
      onSignOut={auth?.signOut ? () => lock('manual', true) : undefined}
      onSaved={async () => {
        loadIcons();
        await persist();
      }}
      sync={{ state, versions, driveOnly: deps.driveOnly === true, offlineFirst: deps.offlineFirst === true, notice: auth?.persistent === false ? strings.googleNotPersistent : undefined, retry: () => void controller.refresh(), reconnect: () => controller.reconnect(),
        actions: {
          submitPassword: (pw) => controller.submitPassword(pw),
          recreateRemote: () => controller.recreateRemote(),
          overwriteRemote: () => controller.overwriteRemote(),
          openFromDrive: async (pw) => {
            const r = await controller.openFromDrive(pw);
            if (typeof r === 'string') return r;
            await controller.flush();
            vault.lock();
            onReplace(r.vault);
            return 'ok';
          },
        } }} />
    {closeAsk && (
      <Confirm danger title={strings.closeDraftTitle} text={strings.closeDraftText} yes={strings.discard}
        onYes={() => { asking.current = false; setCloseAsk(false); lockRef.current('close'); }}
        onNo={() => { asking.current = false; setCloseAsk(false); void desktopSecure()?.closeCancel(); }} />
    )}
    </>
  );
}

/** After `SLOW_KDF_HINT_MS` of `busy`, true: the explanation text (UI.md §5.4). */
function useSlowHint(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const t = setTimeout(() => setSlow(true), SLOW_KDF_HINT_MS);
    return () => clearTimeout(t);
  }, [busy]);
  return slow;
}

function UnlockScreen(props: { auth: AuthPort | null; info: RemoteFileInfo | null; reason: string | null; /** «Сменить»: choose another vault (Electron) or another Google account (browser); a returned string is shown as the reason it was refused. */ onSwitch?: () => unknown; open: (password: string) => Promise<Vault>; onDone: (v: Vault) => void; onForgot: () => void; /** The Drive file is the only copy: offered when it turns out to be broken. */ onVersions?: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const input = useRefocus(error);
  const slow = useSlowHint(busy);
  // Ready to type at once: when the screen appears (not under an open dialog) and when the window comes back with nothing focused.
  useEffect(() => {
    if (!document.querySelector('[aria-modal=true]')) input.current?.focus();
    const onFocus = () => { if (document.activeElement === document.body) input.current?.focus(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  // Which Google account holds the Drive copy: asked from Drive each time, never stored.
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (props.info && props.auth) void lookupAccount(props.auth).then((a) => { if (live && a !== 'out') setEmail(a.email); });
    return () => { live = false; };
  }, [props.info, props.auth]);
  const [path, setPath] = useState<string | null>(null);
  const vf = desktopVaultFile();
  useEffect(() => { if (vf && !props.info) void Promise.resolve().then(() => vf.path()).then(setPath, () => undefined); }, [vf, props.info]);
  const plate = props.info ? { name: strings.plateDrive, detail: email ? `${email} · ${strings.plateDriveFile}` : strings.plateDriveFile }
    : vf ? { name: path ? (path.split(/[\\/]/).pop() ?? path) : strings.unlockFileTitle, detail: path ?? '' }
    : { name: strings.plateBrowser, detail: '' };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || password === '') return;
    const attempt = password;
    setPassword(''); // the field is cleared after each attempt (SECURITY.md §4.2)
    setError(null);
    setBusy(true);
    props.open(attempt).then(props.onDone, (err: unknown) => {
      setBusy(false);
      const damaged = err instanceof VaultOpenError && err.reason === 'format' && props.onVersions !== undefined;
      setBroken(damaged);
      setError(damaged ? strings.driveCorrupted : err instanceof VaultOpenError && err.reason === 'wrong-password' ? strings.wrongPassword : strings.openFailed);
    });
  }

  return (
    <section className="card" aria-labelledby="flow-title">
      <Logo size={88} />
      <h1 id="flow-title">{props.reason ? strings.lockedTitle : props.info ? strings.unlockTitle : desktopVaultFile() ? strings.unlockFileTitle : strings.unlockLocalTitle}</h1>
      {props.reason ? <p role="status">{props.reason}</p> : props.info && <p>{strings.unlockModified(new Date(props.info.modifiedTime))}</p>}
      <div className="plate">
        <span className="plate-ic" aria-hidden="true">{props.info ? icons.cloud : icons.file}</span>
        <span className="plate-txt"><b>{plate.name}</b>{plate.detail !== '' && <small title={plate.detail}>{plate.detail}</small>}</span>
        {props.onSwitch && <button type="button" className="plate-switch" disabled={busy} title={strings.plateSwitchHint} onClick={() => void Promise.resolve(props.onSwitch?.()).then((m) => { if (typeof m === 'string') setError(m); })}>{strings.plateSwitch}</button>}
      </div>
      <form onSubmit={submit}>
        <label htmlFor="mp">{strings.masterPassword}</label>
        <div className="pw-field">
          <input id="mp" ref={input} type={shown ? 'text' : 'password'} {...noSaveProps}
            value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="eye" aria-label={shown ? strings.hidePassword : strings.showPassword} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? icons.eyeOff : icons.eye}</button>
          <button type="submit" className="go" disabled={busy}>{icons.arrow}<span className="vh">{busy ? strings.opening : strings.open}</span></button>
        </div>
        <p className="hint">{desktopVaultFile() ? strings.noSavePasswordHintDesktop : strings.noSavePasswordHint}</p>
        {error && <p role="alert">{error}</p>}
        {broken && <button type="button" disabled={busy} onClick={props.onVersions}>{strings.versionsPick}</button>}
        {busy && <p role="status">{slow ? strings.kdfHint : ''}</p>}
        <button type="button" className="link" disabled={busy} onClick={props.onForgot}>{strings.forgotPassword}</button>
      </form>
      {desktopVaultFile() && <div className="notice">{icons.warn}<span>{strings.offlineOpenNotice}</span></div>}
    </section>
  );
}

function CreateScreen(props: { remote: RemoteVaultStorage; local: LocalVaultStorage; vaults: VaultService; driveOnly: boolean; offline: boolean; onDone: (v: Vault) => void }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [understood, setUnderstood] = useState(false);
  // Electron: where the new vault file will be written (chosen on the start screen).
  const [filePath, setFilePath] = useState<string | null>(null);
  useEffect(() => { if (props.offline) void desktopVaultFile()?.path().then(setFilePath, () => undefined); }, [props.offline]);
  // Offer of the emergency kit (ADR 0008, decision 1): on by default, can be postponed to Settings.
  const [withKit, setWithKit] = useState(true);
  const [kitCode, setKitCode] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'deriving' | 'kit' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);
  // A vault that was created but not uploaded yet (upload failed): retry uploads the same file, not a new key.
  const pending = useRef<{ json: string; vault: Vault } | null>(null);
  const slow = useSlowHint(phase === 'deriving');

  const ready = newPasswordOk(password, repeat) && understood && phase === 'idle';

  // Password was cleared after deriving; on an upload retry only the file is needed.
  const canRetry = pending.current !== null && phase === 'idle';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!(ready || canRetry)) return;
    setError(null);
    if (!pending.current) {
      setPhase('deriving');
      const attempt = password;
      setPassword('');
      setRepeat('');
      try {
        const code = withKit ? await props.vaults.newCode() : null;
        pending.current = await props.vaults.create(attempt, code);
        // The kit comes before the upload: a vault whose code was never shown must not become the only copy.
        if (code) { setKitCode(code); return setPhase('kit'); }
      } catch {
        setPhase('idle');
        return setError(strings.openFailed);
      }
    }
    await save();
  }

  async function save() {
    setError(null);
    try {
      if (!pending.current) return;
      setPhase('saving');
      if (props.offline) {
        // Electron: only the local file; Google is connected later and the engine uploads it then.
        await props.local.write(pending.current.json);
        return props.onDone(pending.current.vault);
      }
      const info = await props.remote.upload(pending.current.json, null);
      await adoptRemote(props.local, pending.current.json, info, Date.now(), !props.driveOnly).catch(() => undefined);
      if (props.driveOnly) await props.local.deleteVault?.().catch(() => undefined); // an earlier failed attempt may have kept a copy
      props.onDone(pending.current.vault);
    } catch {
      setPhase('idle');
      // Drive-only: keep the encrypted new vault as a pending copy so a reload does not lose it; it is synced at the next start.
      if (props.driveOnly && pending.current) {
        const { json } = pending.current;
        void props.local.write(json).then(() => props.local.writeState({ remoteFileId: null, lastSyncedVersion: null, lastSyncedAt: null, dirty: true })).catch(() => undefined);
      }
      setError(pending.current ? strings.saveFailed : strings.openFailed);
    }
  }

  if (phase === 'kit' && kitCode) {
    return (
      <section className="card flow-page" aria-labelledby="flow-title">
        <h1 id="flow-title">{strings.kitTitle}</h1>
        <RecoveryKit code={kitCode} onConfirm={() => { setKitCode(null); void save(); }}
          onCancel={() => { pending.current?.vault.lock(); pending.current = null; setKitCode(null); setPhase('idle'); }} />
      </section>
    );
  }
  return (
    <section className="card flow-page" aria-labelledby="flow-title">
      <h1 id="flow-title">{strings.createTitle}</h1>
      {filePath && <p className="create-where">{strings.createWhere(filePath)}</p>}
      <form className="fcols" onSubmit={submit}>
        <div className="fcol">
          <div className="fcard">
            <h2>{strings.masterPassword}</h2>
            <p className="lead">{strings.flowMasterIntro}</p>
            <NewPasswordFields password={password} repeat={repeat} disabled={phase !== 'idle'} onPassword={setPassword} onRepeat={setRepeat} />
          </div>
          <div className="fnote warn">
            <p>{strings.noRecoveryWarning}</p>
            <label className="fcheck">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
              <span>{strings.understood}</span>
            </label>
          </div>
          <p className="hint">{desktopVaultFile() ? strings.noSavePasswordHintDesktop : strings.noSavePasswordHint}</p>
        </div>
        <div className="fcol">
          <label className="fcheck inline">
            <input type="checkbox" checked={withKit} disabled={phase !== 'idle' || pending.current !== null} onChange={(e) => setWithKit(e.target.checked)} />
            <span>{strings.kitCreateNow}<small>{strings.kitCreateHint}</small></span>
          </label>
          <div className="fcard tips">
            {strings.flowTips.map((t) => <p key={t} className="tip">{icons.check}{t}</p>)}
          </div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={!(ready || canRetry)}>{strings.createVault}</button>
          {phase !== 'idle' && (
            <p role="status">{phase === 'saving' ? strings.saving : slow ? strings.kdfHint : strings.creating}</p>
          )}
        </div>
      </form>
    </section>
  );
}
