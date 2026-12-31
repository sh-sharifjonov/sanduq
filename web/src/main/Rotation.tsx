// Settings → Security / Sync: emergency kit and password change are rotations (ADR 0008 §1, decisions 3, 6, 11).
// The Argon2 work runs in the vault worker; nothing here stores a password or a code beyond the open dialog.
import { useState, type FormEvent } from 'react';
import { normalizeRecoveryCode, type Vault } from 'sanduq-core/src/sanduq';
import type { OldRevisions } from 'sanduq-sync/src/syncTypes';
import { NewPasswordFields, newPasswordOk, noSaveProps, useRefocus } from '../PasswordFields';
import { strings } from '../strings';
import { VaultOpenError, type RotateRequest } from '../vault/vaultService';
import { Dialog } from './Editor';
import { RecoveryKit } from './RecoveryKit';
import type { VersionsPort } from './Versions';

/** What Settings may do with the open vault. Built by OpenVault; null while locked. */
export interface VaultSession {
  hasRecoveryCode: boolean;
  /** Google Drive is connected (false: Electron vault kept only on this computer); hides the revisions checkbox. */
  drive: boolean;
  /** Settings → «Подключить Google Drive»: the same flow as the banner (sign in, then sync). Call from the click. */
  reconnect?(): Promise<void>;
  /** Worker: opens the current file with `req.password`, rotates, returns the new vault. Nothing is persisted yet. */
  rotate(req: RotateRequest): Promise<Vault>;
  /** Persists the rotated vault (browser copy + marker) and swaps it for the open one; rejects if the copy could not be written. */
  commit(next: Vault, purgeOldRevisions: boolean): Promise<void>;
  newCode(): Promise<string>;
  /** Settings → «Прошлые версии»; absent when Drive is not connected. */
  versions?: VersionsPort;
  oldRevisions(): Promise<OldRevisions | null>;
  deleteOldRevisions(): Promise<void>;
  /** Electron: move the vault file (save dialog); false when cancelled. */
  moveFile?(): Promise<boolean>;
}

export type RotationMode = 'change' | 'create' | 'new' | 'remove';
const TITLES: Record<RotationMode, string> = {
  change: strings.rotTitleChange, create: strings.rotTitleCreate, new: strings.rotTitleNew, remove: strings.rotTitleRemove,
};

export function RotationDialog({ mode, session, onClose }: { mode: RotationMode; session: VaultSession; onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [haveCode, setHaveCode] = useState(true);
  const [code, setCode] = useState('');
  const [purge, setPurge] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRefocus(error);
  // The rotated vault waits for the kit to be confirmed: only then it is persisted (a closed tab loses nothing).
  const [kit, setKit] = useState<{ next: Vault; code: string } | null>(null);

  const change = mode === 'change';
  const keepCode = change && session.hasRecoveryCode && haveCode;
  const ready = current !== '' && (!change || newPasswordOk(password, repeat)) && (!keepCode || code.trim() !== '');

  async function commit(next: Vault) {
    setBusy(true);
    setError(null);
    try {
      await session.commit(next, purge);
      onClose();
    } catch {
      setBusy(false);
      setError(strings.rotateSaveFailed);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setError(null);
    let recoveryCode: string | null;
    let confirmCode: string | undefined;
    try {
      if (mode === 'remove') recoveryCode = null;
      else if (mode === 'create' || mode === 'new' || (change && session.hasRecoveryCode && !haveCode)) recoveryCode = await session.newCode();
      else if (keepCode) recoveryCode = confirmCode = normalizeRecoveryCode(code);
      else recoveryCode = null;
    } catch {
      return setError(strings.wrongRecoveryCode);
    }
    const attempt = { password: current, newPassword: change ? password : current, recoveryCode, confirmCode };
    setCurrent(''); setPassword(''); setRepeat(''); setCode('');
    setBusy(true);
    try {
      const next = await session.rotate(attempt);
      if (recoveryCode !== null && !(keepCode)) { setKit({ next, code: recoveryCode }); setBusy(false); return; }
      await commit(next);
    } catch (err) {
      setBusy(false);
      setError(err instanceof VaultOpenError && err.reason === 'wrong-password' ? strings.wrongPassword
        : err instanceof VaultOpenError && err.reason === 'wrong-code' ? strings.wrongRecoveryCode : strings.rotateFailed);
    }
  }

  if (kit) {
    const discard = () => { kit.next.lock(); onClose(); };
    return (
      <Dialog title={strings.kitTitle} size="wide" onEscape={discard}>
        <RecoveryKit code={kit.code} busy={busy} error={error} onCancel={discard} onConfirm={() => void commit(kit.next)} />
      </Dialog>
    );
  }
  return (
    <Dialog title={TITLES[mode]} size={change ? 'wide' : 'mid'} onEscape={() => !busy && onClose()}>
      <form className={change ? 'fcols' : 'fcols one'} onSubmit={(e) => void submit(e)}>
        <div className="fcol">
          <div className="fcard">
            {change && <h2>{strings.flowPasswordTitle}</h2>}
            <label>{strings.rotCurrentPassword}
              <input ref={first} type="password" {...noSaveProps} value={current} disabled={busy} onChange={(e) => setCurrent(e.target.value)} />
            </label>
            {change && <NewPasswordFields label={strings.rotNewPassword} password={password} repeat={repeat} disabled={busy} onPassword={setPassword} onRepeat={setRepeat} />}
          </div>
          <p className={mode === 'remove' ? 'fnote warn' : 'fnote'}>{mode === 'remove' ? strings.rotRemoveWarn : strings.rotNote}</p>
        </div>
        <div className="fcol">
          {change && session.hasRecoveryCode && (
            <fieldset className="fcard">
              <legend>{strings.flowCodeTitle}</legend>
              <label className="fopt"><input type="radio" name="rc" checked={haveCode} onChange={() => setHaveCode(true)} /><span>{strings.rotHaveCode}<small>{strings.rotCodeHint}</small></span></label>
              <label className="fopt"><input type="radio" name="rc" checked={!haveCode} onChange={() => setHaveCode(false)} /><span>{strings.rotNoCode}<small>{strings.rotNoCodeHint}</small></span></label>
              {haveCode ? (
                <label>{strings.rotEnterCode}
                  <input className="code-input" {...noSaveProps} value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} />
                </label>
              ) : null}
            </fieldset>
          )}
          {session.drive && (
            <label className="fcheck">
              <input type="checkbox" checked={purge} disabled={busy} onChange={(e) => setPurge(e.target.checked)} />
              <span>{strings.rotPurgeLabel}<small>{strings.rotPurgeHint}</small></span>
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">{strings.kdfHint}</p>}
          <div className="modal-acts">
            <button type="submit" className={mode === 'remove' ? 'danger' : 'primary'} disabled={busy || !ready}>{strings.rotSubmit}</button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
