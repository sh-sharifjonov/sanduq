// Status-bar text and §5.7 banners for the sync state. Neutral tone unless data is at risk.
import { useEffect, useState } from 'react';
import { strings } from '../strings';
import { isDesktopShell } from '../desktopSecure';
import { Icon } from './Icon';
import type { SyncUiState } from '../sync/SyncController';
import { VersionsDialog, type VersionsPort } from './Versions';
import { SyncDialog, type SyncActions, type SyncDialogKind } from './SyncDialogs';

export interface SyncView {
  state: SyncUiState;
  retry(): void;
  /** Must call GoogleAuth.signIn() synchronously (popup from the click). */
  reconnect(): void;
  /** Without it the banners have no dialog buttons. */
  actions?: SyncActions;
  /** `remoteCorrupted` → «Выбрать прошлую версию». */
  versions?: VersionsPort;
  /** Calm notice shown when no sync banner is up (Electron: the Google sign-in will not survive a restart). */
  notice?: string;
  /** Browser: the vault lives in Drive; unsent edits are shown as such. */
  driveOnly?: boolean;
  /** Electron: Google is optional; «authRequired» reads as «not connected», the button is «Подключить Google Drive». */
  offlineFirst?: boolean;
}

const ICON = { synced: '●', merged: '●', syncing: '⟳', pending: '◐', offline: '○', authRequired: '◔', needsPassword: '⚠', accessRevoked: '⚠', problem: '⚠', idle: '' } as const;

function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function SyncStatusText({ sync }: { sync: SyncView }) {
  const now = useMinuteClock();
  const s = sync.state;
  const text = {
    idle: '',
    syncing: strings.syncSyncing,
    pending: sync.driveOnly ? strings.syncPendingDrive : strings.syncPending,
    merged: strings.syncMerged,
    synced: s.lastSyncedAt === null ? strings.syncSynced(0) : strings.syncSynced(Math.max(0, Math.floor((Math.max(now, s.lastSyncedAt) - s.lastSyncedAt) / 60_000))),
    offline: sync.driveOnly ? strings.syncOfflineDrive : strings.syncOffline,
    authRequired: sync.offlineFirst ? strings.syncLocalOnly : strings.syncAuth,
    accessRevoked: strings.syncRevoked,
    needsPassword: strings.syncNeedsPassword,
    problem: strings.syncProblem,
  }[s.indicator];
  if (text === '') return null;
  return (
    <span className="sync-status" data-sync={s.indicator}>
      <span aria-hidden="true" className={ICON[s.indicator] === '●' ? 'dot' : undefined}>{ICON[s.indicator] === '●' ? '' : ICON[s.indicator]}</span> {text}
      {s.indicator === 'offline' && <button type="button" onClick={sync.retry}>{strings.syncRetry}</button>}
    </span>
  );
}

type Banner = { text: string; action?: 'reconnect' | 'signInAgain'; dialog?: SyncDialogKind; versions?: boolean; danger?: boolean };

function bannerFor(s: SyncUiState, offlineFirst = false): Banner | null {
  switch (s.indicator) {
    case 'authRequired': return { text: offlineFirst ? strings.bannerConnect : isDesktopShell() ? strings.bannerAuthDesktop : s.popupBlocked ? strings.bannerPopupBlocked : strings.bannerAuth, action: 'reconnect' };
    case 'accessRevoked': return { text: strings.bannerRevoked, action: 'signInAgain' };
    case 'needsPassword': return { text: s.sameVault ? strings.bannerNeedsPassword : strings.bannerOtherVaultPassword, dialog: 'password' };
    case 'problem':
      switch (s.problem) {
        case 'differentVault': return { text: strings.bannerDifferentVault, dialog: 'differentVault' };
        case 'remoteMissing': return { text: strings.bannerRemoteMissing, dialog: 'remoteMissing' };
        case 'remoteCorrupted': return { text: strings.bannerCorrupted, versions: true, danger: true };
        case 'updateRequired': return { text: strings.bannerUpdateRequired };
        default: return { text: strings.bannerUnknown };
      }
    default: return null;
  }
}

/** Above the table; closable, the status bar keeps the state. Reappears when the state changes. */
export function SyncBanner({ sync }: { sync: SyncView }) {
  const b = bannerFor(sync.state, sync.offlineFirst) ?? (sync.notice ? { text: sync.notice } : null);
  const key = `${sync.notice ?? ''}${sync.state.indicator}:${sync.state.problem ?? ''}:${sync.state.popupBlocked}`;
  const [closed, setClosed] = useState<string | null>(null);
  const [open, setOpen] = useState<SyncDialogKind | null>(null);
  // Not tied to the state, unlike the dialog below: a periodic sync must not close it while the user is choosing entries.
  const [versionsOpen, setVersionsOpen] = useState(false);
  const versions = versionsOpen && sync.versions
    ? <VersionsDialog port={sync.versions} corrupted={sync.state.problem === 'remoteCorrupted'} onClose={() => setVersionsOpen(false)} /> : null;
  // The dialog follows the state: when sync resolves the problem the banner and the dialog go away together.
  const dialog = sync.actions && b?.dialog && open === b.dialog
    ? <SyncDialog kind={b.dialog} actions={sync.actions} sameVault={sync.state.sameVault} onClose={() => setOpen(null)} /> : null;
  const shown = b !== null && (closed !== key || dialog !== null);
  return (
    <>
    {shown && <div className={`banner${b.danger ? ' danger' : ''}`} role="status">
      <span aria-hidden="true">{b.danger || sync.state.indicator === 'accessRevoked' || sync.state.indicator === 'needsPassword' ? '⚠' : 'ⓘ'}</span>
      <p>{b.text}</p>
      {b.action && <button type="button" className="primary" onClick={sync.reconnect}>{b.action === 'reconnect' ? (sync.offlineFirst ? strings.connectGoogle : strings.reconnectGoogle) : strings.signInAgain}</button>}
      {b.dialog && sync.actions && (
        <button type="button" className="primary" onClick={() => setOpen(b.dialog ?? null)}>
          {b.dialog === 'password' ? strings.syncEnterPassword : b.dialog === 'remoteMissing' ? strings.syncUploadToDrive : strings.syncChoose}
        </button>
      )}
      {b.versions && sync.versions && <button type="button" className="primary" onClick={() => setVersionsOpen(true)}>{strings.versionsPick}</button>}
      <button type="button" aria-label={strings.dismiss} onClick={() => setClosed(key)}><Icon name="close" size={14} /></button>
    </div>}
    {dialog}
    {versions}
    </>
  );
}
