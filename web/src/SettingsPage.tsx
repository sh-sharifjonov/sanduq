import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { LocalVaultStorage } from 'sanduq-sync/src/syncTypes';
import { strings } from './strings';
import { desktopPlatform, desktopSecure, desktopSiteIcon } from './desktopSecure';
import type { AuthPort } from './VaultFlow';
import { SIGNED_OUT_EVENT } from './google/desktopAuth';
import { lookupAccount, type Account as LookedUp } from './google/account';
import { PALETTES, normalize, type Look, type Palette, type Settings, type Theme } from './settings';
import { RotationDialog, type RotationMode, type VaultSession } from './main/Rotation';
import { VersionsDialog } from './main/Versions';
import { Select } from './Select';
import { Icon } from './main/Icon';
import { useDialogDrag } from './dialogDrag';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

function usePersist(): string {
  const [text, setText] = useState<string>(strings.persistUnknown);
  useEffect(() => {
    navigator.storage?.persisted?.().then(
      (p) => setText(p ? strings.persistGranted : strings.persistNotGranted),
      () => undefined,
    );
  }, []);
  return text;
}

/** Where Google stands: not connected, or connected (e-mail from Drive `about`, in memory only; null when Google does not give it). */
type Account = 'checking' | LookedUp;

/** Argon2id parameters of the local vault file: the header is not secret. Null if there is no file or it is unreadable. */
function useKdf(local: LocalVaultStorage | undefined): { ops: number; mem: number } | null {
  const [kdf, setKdf] = useState<{ ops: number; mem: number } | null>(null);
  useEffect(() => {
    let live = true;
    void local?.read().then((json) => {
      const k = json === null ? undefined : (JSON.parse(json) as { kdf?: { ops?: unknown; mem?: unknown } }).kdf;
      if (live && typeof k?.ops === 'number' && typeof k.mem === 'number') setKdf({ ops: k.ops, mem: k.mem });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [local]);
  return kdf;
}

const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;
export const kdfText = (k: { ops: number; mem: number }): string =>
  `${Math.round(k.mem / 1048576)} МиБ памяти · ${k.ops} ${plural(k.ops, 'проход', 'прохода', 'проходов')}`;

// Section list, tints and icon paths exactly as drawn in docs/design/2.0/Settings.dc.html.
const SECTIONS = [
  { id: 'gen', label: strings.settingsGeneral, tint: '#8E8E93', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' },
  { id: 'sec', label: strings.settingsSecurity, tint: '#047857', icon: 'M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z' },
  { id: 'sync', label: strings.settingsSync, tint: '#0A84FF', icon: 'M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M21 4v5h-5M3 20v-5h5' },
  { id: 'look', label: strings.settingsAppearance, tint: '#BF5AF2', icon: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.5 0-1-1-1.4-1-2.5 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4c0-4.7-4-8.5-9-8.5z' },
  { id: 'gen2', label: strings.settingsGenerator, tint: '#FF9F0A', icon: 'M15 4V2M15 16v-2M8 9h2M20 9h2M3 21l9-9' },
  { id: 'io', label: strings.settingsImportExport, tint: '#5E5CE6', icon: 'M12 3v12M7 10l5 5 5-5M5 21h14' },
  { id: 'sup', label: strings.supportedTitle, tint: '#636366', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="sgroup-wrap">
    {title && <h2>{title}</h2>}
    <div className="sgroup">{children}</div>
  </section>
);
const Row = ({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) => (
  <div className="srow">
    <span className="stxt"><span>{label}</span>{hint && <small>{hint}</small>}</span>
    {children}
  </div>
);
/** Pill dropdown («5 минут ▼»): the themed Select (button + listbox). */
function Pick({ label, value, options, onPick }: { label: string; value: number; options: [number, string][]; onPick: (n: number) => void }) {
  const all = options.some(([v]) => v === value) ? options : [...options, [value, String(value)] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <Select className="pill-select" ariaLabel={label} value={String(value)} onChange={(v) => onPick(Number(v))} options={all.map(([v, t]) => ({ value: String(v), label: t }))} />
  );
}
const min = (n: number): [number, string] => [n, `${n} ${plural(n, 'минута', 'минуты', 'минут')}`];
const sec = (n: number): [number, string] => [n, `${n} ${plural(n, 'секунда', 'секунды', 'секунд')}`];
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Settings as a modal dialog over the main window (docs/design/2.0/Settings.dc.html). Opened by #/settings (Сервис → Настройки, Ctrl+,). */
export function SettingsDialog({ settings: saved, onChange, onPreviewLook, auth = null, local, session = null, onClose }: { settings: Settings; /** «Сохранить»: applies the draft. */ onChange: (s: Settings) => void; /** Live theme and colours preview while the dialog is open; null when it goes away (× / Esc / after saving). */ onPreviewLook?: (l: Look | null) => void; auth?: AuthPort | null; local?: LocalVaultStorage; /** The open vault (null while locked: the vault-bound rows are hidden). */ session?: VaultSession | null; onClose: () => void }) {
  // Value settings are a draft: «Сохранить» applies it, × / Esc drops it. Action buttons (sign out, rotation, …) stay immediate.
  const [settings, setDraft] = useState(saved);
  useEffect(() => () => onPreviewLook?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on close
  const [rotation, setRotation] = useState<RotationMode | null>(null);
  const [versions, setVersions] = useState(false);
  const persist = usePersist();
  const kdf = useKdf(local);
  const [account, setAccount] = useState<Account>('checking');
  useEffect(() => {
    let live = true;
    if (!auth) return;
    void lookupAccount(auth).then((a) => { if (live) setAccount(a); });
    return () => { live = false; };
  }, [auth]);
  const [section, setSection] = useState<SectionId>('sec');
  const ref = useRef<HTMLDivElement>(null);
  const current = SECTIONS.find((s) => s.id === section)!;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
    return () => { if (back?.isConnected) back.focus(); }; // focus returns to where the dialog was opened from
  }, []);
  function onKeyDown(ev: ReactKeyboardEvent) {
    ev.stopPropagation(); // the main screen's shortcuts stay quiet while the dialog is open
    if (ev.key === 'Escape') return void (ev.preventDefault(), onClose());
    if ((ev.ctrlKey || ev.metaKey) && ev.code === 'KeyS') return void (ev.preventDefault(), save());
    if (ev.key === 'Tab' && ref.current) {
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null || e === document.activeElement);
      const [first, last] = [items[0], items[items.length - 1]];
      if (ev.shiftKey && document.activeElement === first) return void (ev.preventDefault(), last?.focus());
      if (!ev.shiftKey && document.activeElement === last) return void (ev.preventDefault(), first?.focus());
    }
  }
  function onNavKey(ev: ReactKeyboardEvent) {
    const at = SECTIONS.findIndex((s) => s.id === section);
    const to = ev.key === 'ArrowDown' ? at + 1 : ev.key === 'ArrowUp' ? at - 1 : null;
    if (to === null) return;
    ev.preventDefault();
    const next = SECTIONS[(to + SECTIONS.length) % SECTIONS.length]!.id;
    setSection(next);
    queueMicrotask(() => document.getElementById(`st-${next}`)?.focus());
  }
  const signOut = () => {
    void auth?.signOut?.().then(() => {
      setAccount('out');
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }, () => undefined); // failed: the button stays, nothing changed
  };
  /** Same flow as the banner when the vault is open (sign in, then sync); locked: just the sign-in. Called from the click. */
  const connect = () => {
    const done = session?.reconnect ? session.reconnect() : (auth?.signIn() ?? Promise.resolve());
    void done.then(() => auth && lookupAccount(auth)).then((a) => a && setAccount(a), () => undefined);
  };
  const set = (patch: Partial<Settings>) => setDraft(normalize({ ...settings, ...patch }));
  const look = (patch: Partial<Look>) => { set(patch); onPreviewLook?.({ theme: settings.theme, palette: settings.palette, ...patch }); };
  const onDrag = useDialogDrag(ref);
  // Start at login is OS state (main reads it back); like the other values it is applied by «Сохранить».
  const [autostart, setAutostart] = useState<boolean | null>(null);
  useEffect(() => { void desktopSecure()?.autostart?.().then(setAutostart, () => undefined); }, []);
  const save = () => {
    if (autostart !== null) void desktopSecure()?.autostart?.(autostart).catch(() => undefined);
    onChange(settings);
    onClose();
  };
  const sdesk = (window as unknown as { sanduqDesktop?: { version?: string; vaultFile?: { path(): Promise<string | null>; reveal?(): Promise<void> } } }).sanduqDesktop;
  const shell = desktopSecure() !== undefined;
  const pane = (id: SectionId, children: ReactNode) => (
    <div role="tabpanel" id={`sp-${id}`} aria-labelledby={`st-${id}`} hidden={section !== id} className="spane">{children}</div>
  );
  return (
    <div className="modal-scrim sdlg-scrim">
      <div ref={ref} className="sdlg" role="dialog" aria-modal="true" aria-label={strings.settings} onKeyDown={onKeyDown}>
        <header className="sdlg-head dlg-drag" onPointerDown={onDrag}>
          <span className="sdlg-title">{strings.settings}</span>
          <div className="sdlg-sec">
            <span>{current.label}</span>
            <button type="button" className="primary" title="Ctrl+S" onClick={save}>{strings.save}</button>
            <button type="button" className="dlg-x" aria-label={strings.close} title={`${strings.close} (Esc)`} onClick={onClose}><Icon name="close" size={16} /></button>
          </div>
        </header>
        <div className="sdlg-body">
          <nav className="snav" aria-label={strings.settingsSections} role="tablist" aria-orientation="vertical" onKeyDown={onNavKey}>
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" role="tab" id={`st-${s.id}`} aria-selected={section === s.id} aria-controls={`sp-${s.id}`} tabIndex={section === s.id ? 0 : -1} onClick={() => setSection(s.id)}>
                <span className="stint" aria-hidden="true" style={{ background: s.tint }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={s.icon} /></svg>
                </span>
                {s.label}
              </button>
            ))}
          </nav>
          <div className="smain">
            <div className="scol">
              {pane('gen', <Group title={strings.settingsApp}>
                <Row label={strings.settingsLanguage}><span className="pill">{strings.languageRu}</span></Row>
                {sdesk?.version && <Row label={strings.settingsVersion}><span className="pill">{sdesk.version}</span></Row>}
                {autostart !== null && <Row label={strings.settingsAutostart}>
                  <input type="checkbox" role="switch" aria-label={strings.settingsAutostart} checked={autostart} onChange={(e) => setAutostart(e.target.checked)} />
                </Row>}
                {shell && <Row label={strings.settingsCloseToTray} hint={strings.settingsCloseToTrayHint}>
                  <input type="checkbox" role="switch" aria-label={strings.settingsCloseToTray} checked={settings.closeToTray} onChange={(e) => set({ closeToTray: e.target.checked })} />
                </Row>}
                {desktopSiteIcon() && <Row label={strings.settingsSiteIcons} hint={strings.settingsSiteIconsHint}>
                  <input type="checkbox" role="switch" aria-label={strings.settingsSiteIcons} checked={settings.siteIcons} onChange={(e) => set({ siteIcons: e.target.checked })} />
                </Row>}
              </Group>)}
              {pane('sec', <>
                <Group title={strings.settingsLock}>
                  <Row label={strings.settingsAutoLockShort} hint={strings.settingsAutoLockHint}>
                    <Pick label={strings.settingsAutoLockShort} value={settings.autoLockMin} options={[...[1, 2, 5, 10, 15, 30, 60].map(min), ...(shell ? [[0, strings.settingsAutoLockNever] as [number, string]] : [])]} onPick={(n) => set({ autoLockMin: n })} />
                  </Row>
                  {shell ? (<>
                    <Row label={strings.settingsLockSleep} hint={strings.settingsLockSleepHint}>
                      <input type="checkbox" role="switch" aria-label={strings.settingsLockSleep} checked={settings.lockOnSleep} onChange={(e) => set({ lockOnSleep: e.target.checked })} />
                    </Row>
                    <Row label={strings.settingsLockMinimize}>
                      <input type="checkbox" role="switch" aria-label={strings.settingsLockMinimize} checked={settings.lockOnMinimize} onChange={(e) => set({ lockOnMinimize: e.target.checked })} />
                    </Row>
                  </>) : (
                    <Row label={strings.settingsHiddenLockShort} hint={strings.settingsHiddenLockHint}>
                      <Pick label={strings.settingsHiddenLockShort} value={settings.hiddenLockSec} options={[0, 10, 30, 60, 120, 300].map((n): [number, string] => (n === 0 ? [0, strings.settingsImmediately] : sec(n)))} onPick={(n) => set({ hiddenLockSec: n })} />
                    </Row>
                  )}
                </Group>
                <Group title={strings.settingsClipboard}>
                  <Row label={strings.settingsClipboardOn} hint={strings.settingsClipboardOnHint}>
                    <input type="checkbox" role="switch" aria-label={strings.settingsClipboardOn} checked disabled readOnly />
                  </Row>
                  <Row label={strings.settingsClipboardAfter} hint={strings.settingsClipboardAfterHint}>
                    <Pick label={strings.settingsClipboardAfter} value={settings.clipboardClearSec} options={[10, 20, 30, 60, 120, 300].map(sec)} onPick={(n) => set({ clipboardClearSec: n })} />
                  </Row>
                </Group>
                {(kdf || session) && <Group title={strings.settingsMasterPassword}>
                  {session && <Row label={strings.changePasswordRow}>
                    <button type="button" className="sbtn" onClick={() => setRotation('change')}>{strings.changePassword}</button>
                  </Row>}
                  {kdf && <Row label={strings.settingsKdf} hint={kdfText(kdf)}><span className="pill">Argon2id</span></Row>}
                </Group>}
                {session && <Group title={strings.settingsRecovery}>
                  {!session.hasRecoveryCode && <p className="srow" role="status">{strings.kitReminder}</p>}
                  <Row label={session.hasRecoveryCode ? strings.kitStatusOn : strings.kitStatusOff}>
                    {session.hasRecoveryCode ? (<>
                      <button type="button" className="sbtn" onClick={() => setRotation('new')}>{strings.kitNew}</button>
                      <button type="button" className="sbtn danger" onClick={() => setRotation('remove')}>{strings.kitRemove}</button>
                    </>) : <button type="button" className="sbtn" onClick={() => setRotation('create')}>{strings.kitCreate}</button>}
                  </Row>
                </Group>}
              </>)}
              {pane('sync', <>
                <Group title={strings.settingsGoogle}>
                  {auth && account !== 'checking' && (<>
                    {auth.persistent === false && account !== 'out' && <p className="srow" role="status">{strings.googleNotPersistent}</p>}
                    {account === 'out' ? (
                      <Row label={strings.googleNotConnected} hint={strings.settingsDriveHint}>
                        <button type="button" className="sbtn" onClick={connect}>{strings.connectGoogle}</button>
                      </Row>
                    ) : (
                      <Row label={account.email ?? strings.googleConnected} hint={account.email ? strings.googleAccount : strings.settingsDriveHint}>
                        {auth.signOut && <button type="button" className="sbtn danger" onClick={signOut}>{strings.settingsSignOutGoogle}</button>}
                      </Row>
                    )}
                  </>)}
                  {desktopPlatform() === '' && <p className="srow muted" role="status">{persist}</p>}
                </Group>
                {session?.versions && <Group title={strings.versionsTitle}>
                  <Row label={strings.versionsRow} hint={strings.versionsRowHint}>
                    <button type="button" className="sbtn" onClick={() => setVersions(true)}>{strings.versionsShow}</button>
                  </Row>
                </Group>}
                {session && <OldRevisionsGroup session={session} />}
                {sdesk?.vaultFile && <LocalCopy path={sdesk.vaultFile.path} reveal={sdesk.vaultFile.reveal} move={session?.moveFile} />}
              </>)}
              {pane('look', <Group title={strings.themeLabel}>
                <Row label={strings.settingsAppearance}>
                  <Select className="pill-select" ariaLabel={strings.themeLabel} value={settings.theme} onChange={(v) => look({ theme: v as Theme })} options={themes.map((t) => ({ value: t.value, label: t.label }))} />
                </Row>
                <Row label={strings.paletteLabel}>
                  <Select className="pill-select" ariaLabel={strings.paletteLabel} value={settings.palette} onChange={(v) => look({ palette: v as Palette })} options={PALETTES.map((p) => ({ value: p, label: strings.palettes[p] }))} />
                </Row>
              </Group>)}
              {pane('gen2', <Group><p className="srow muted">{strings.settingsGeneratorNote}</p></Group>)}
              {pane('io', <Group><p className="srow muted">{strings.settingsImportExportNote}</p></Group>)}
              {pane('sup', <Group title={strings.supportedTitle}>
                <table>
                  <thead><tr><th scope="col">{strings.supportedFeature}</th><th scope="col">{shell ? strings.supportedApp : strings.supportedBrowser}</th></tr></thead>
                  <tbody>{(shell ? strings.supportedDesktop(desktopPlatform()) : strings.supported).map(([f, v]) => <tr key={f}><th scope="row">{f}</th><td>{v}</td></tr>)}</tbody>
                </table>
              </Group>)}
            </div>
          </div>
        </div>
      </div>
      {versions && session?.versions && <VersionsDialog port={session.versions} onClose={() => setVersions(false)} />}
      {rotation && session && <RotationDialog mode={rotation} session={session} onClose={() => setRotation(null)} />}
    </div>
  );
}

/** «В Drive N версий до смены пароля…» + «Удалить сейчас» (decision 6): shown only while such versions are left. */
function OldRevisionsGroup({ session }: { session: VaultSession }) {
  const [old, setOld] = useState<{ count: number; until: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void session.oldRevisions().then((o) => live && setOld(o), () => undefined); // no Drive: nothing to show
    return () => { live = false; };
  }, [session]);
  if (!old) return null;
  const remove = () => {
    setBusy(true);
    setFailed(false);
    session.deleteOldRevisions().then(() => setOld(null), () => { setBusy(false); setFailed(true); });
  };
  return (
    <Group title={strings.settingsRevisions}>
      <Row label={strings.oldRevisions(old.count, new Date(old.until).toLocaleDateString('ru-RU'))} hint={strings.oldRevisionsHint}>
        <button type="button" className="sbtn danger" disabled={busy} onClick={remove}>{strings.deleteNow}</button>
      </Row>
      {failed && <p className="srow" role="alert">{strings.deleteNowFailed}</p>}
    </Group>
  );
}

/** Electron: where the local `.sanduq` file is (read-only here; «Файл → Открыть/Сохранить как» change it). */
/** Electron: where the vault file lives. «Переместить…» = «Файл → Сохранить как…» (only while the vault is open); «Показать в папке» opens the file manager. */
function LocalCopy({ path, reveal, move }: { path: () => Promise<string | null>; reveal?: () => Promise<void>; move?: () => Promise<boolean> }) {
  const [p, setP] = useState<string | null>(null);
  useEffect(() => { void path().then(setP, () => undefined); }, [path]);
  if (!p) return null;
  const moveIt = () => void move?.().then(async (ok) => { if (ok) setP(await path()); }, () => undefined);
  return (
    <Group title={strings.settingsLocalCopy}>
      <Row label={strings.settingsLocation} hint={p}>
        {move && <button type="button" className="sbtn" onClick={moveIt}>{strings.settingsMoveFile}</button>}
        {reveal && <button type="button" className="sbtn" onClick={() => void reveal().catch(() => undefined)}>{strings.settingsRevealFile}</button>}
      </Row>
    </Group>
  );
}
