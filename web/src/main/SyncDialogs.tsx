// Dialogs for sync states that need a decision (UI.md §5.7, SYNC.md): new password, different vault, file missing in Drive.
// Passwords live only in the input; the field is cleared after each attempt and nothing is stored.
import { useState, type FormEvent } from 'react';
import { strings } from '../strings';
import { icons } from '../Welcome';
import { Confirm, Dialog } from './Editor';

export type SyncDialogKind = 'password' | 'differentVault' | 'remoteMissing';

export interface SyncActions {
  submitPassword(password: string): Promise<'ok' | 'wrongPassword' | 'differentVault' | 'failed'>;
  recreateRemote(): Promise<void>;
  /** Replaces the Drive file with the browser copy (no merge). */
  overwriteRemote(): Promise<void>;
  /** Replaces the open vault with the one from Drive (and the browser copy). */
  openFromDrive(password: string): Promise<'ok' | 'wrongPassword' | 'failed'>;
}

const pwProps = { autoComplete: 'off', spellCheck: false, translate: 'no', 'data-1p-ignore': true, 'data-lpignore': 'true' } as const;

/** `submit` returns an error text to keep the dialog open, or null when done. */
function PasswordDialog(props: { title: string; hint: string; submitLabel: string; submit: (pw: string) => Promise<string | null>; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || password === '') return;
    const attempt = password;
    setPassword('');
    setError(null);
    setBusy(true);
    const err = await props.submit(attempt);
    if (err === null) return props.onClose();
    setBusy(false);
    setError(err);
  }
  return (
    <Dialog title={props.title} onEscape={props.onClose}>
      <form className="fcols" onSubmit={(e) => void onSubmit(e)}>
        <div className="fcol">
          <div className="fhero">{icons.lock}<p>{props.hint}</p></div>
        </div>
        <div className="fcol">
          <div className="fcard">
            <label>{strings.masterPassword}
              <input type="password" {...pwProps} value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="modal-acts">
              <button type="button" onClick={props.onClose} disabled={busy}>{strings.cancel}</button>
              <button type="submit" className="primary" disabled={busy}>{busy ? strings.opening : props.submitLabel}</button>
            </div>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export function SyncDialog({ kind, actions, sameVault = false, onClose }: { kind: SyncDialogKind; actions: SyncActions; /** needsPassword: the Drive file is this vault (password changed elsewhere), not another one. */ sameVault?: boolean; onClose: () => void }) {
  const [step, setStep] = useState<'choose' | 'confirm' | 'overwrite' | 'password'>('choose');
  if (kind === 'password') {
    return (
      <PasswordDialog title={strings.syncPwTitle} hint={`${sameVault ? strings.syncPwSame : strings.syncPwOther}. ${strings.syncPwHint}`} submitLabel={strings.syncPwSubmit} onClose={onClose}
        submit={async (pw) => {
          const r = await actions.submitPassword(pw);
          return r === 'ok' || r === 'differentVault' ? null : r === 'wrongPassword' ? strings.wrongPassword : strings.openFailed;
        }} />
    );
  }
  if (kind === 'remoteMissing') {
    return (
      <Confirm title={strings.syncMissingTitle} text={strings.syncMissingText} yes={strings.syncMissingYes} no={strings.cancel}
        onNo={onClose} onYes={() => { void actions.recreateRemote(); onClose(); }} />
    );
  }
  if (step === 'choose') {
    return (
      <Dialog title={strings.syncDifferentTitle} onEscape={onClose}>
        <p>{strings.syncDifferentText}</p>
        <div className="modal-acts">
          <button type="button" onClick={onClose}>{strings.cancel}</button>
          <button type="button" onClick={() => setStep('overwrite')}>{strings.syncOverwriteDrive}</button>
          <button type="button" className="primary" onClick={() => setStep('confirm')}>{strings.syncOpenFromDrive}</button>
        </div>
      </Dialog>
    );
  }
  if (step === 'overwrite') {
    return <Confirm title={strings.syncOverwriteDrive} text={strings.syncOverwriteWarning} yes={strings.syncOverwriteYes} no={strings.cancel} danger
      onNo={onClose} onYes={() => { void actions.overwriteRemote(); onClose(); }} />;
  }
  if (step === 'confirm') {
    return <Confirm title={strings.syncOpenFromDrive} text={strings.syncReplaceLocalWarning} yes={strings.syncReplaceLocalYes} no={strings.cancel} danger
      onNo={onClose} onYes={() => setStep('password')} />;
  }
  return (
    <PasswordDialog title={strings.syncDrivePwTitle} hint={strings.syncDrivePwHint} submitLabel={strings.open} onClose={onClose}
      submit={async (pw) => {
        const r = await actions.openFromDrive(pw);
        return r === 'ok' ? null : r === 'wrongPassword' ? strings.wrongPassword : strings.openFailed;
      }} />
  );
}
