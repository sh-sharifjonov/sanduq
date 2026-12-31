// «Забыли пароль?» (ADR 0008 §2, decisions 4 and 6): the recovery code opens the vault, a new master password is mandatory,
// the rotation makes a new code, and the new kit is shown before anything is persisted.
import { useState, type FormEvent } from 'react';
import type { Vault } from 'sanduq-core/src/sanduq';
import { NewPasswordFields, newPasswordOk, noSaveProps, useRefocus } from './PasswordFields';
import { RecoveryKit } from './main/RecoveryKit';
import { strings } from './strings';
import { VaultOpenError, type VaultService } from './vault/vaultService';

export function RecoverScreen(props: {
  vaults: VaultService;
  json: string;
  onBack: () => void;
  /** false: Electron vault with no Drive file found; the revisions checkbox is hidden. */
  drive?: boolean;
  /** Persists the rotated vault (browser copy + marker) and opens it. Rejects if that failed. */
  onDone: (vault: Vault, purgeOldRevisions: boolean) => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [purge, setPurge] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRefocus(error);
  const [kit, setKit] = useState<{ vault: Vault; code: string } | null>(null);
  const ready = code.trim() !== '' && newPasswordOk(password, repeat) && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    const attempt = { code, password };
    setCode(''); setPassword(''); setRepeat('');
    setError(null);
    setBusy(true);
    try {
      const fresh = await props.vaults.newCode();
      const r = await props.vaults.recover(props.json, attempt.code, attempt.password, fresh);
      setKit({ vault: r.vault, code: fresh });
    } catch (err) {
      const reason = err instanceof VaultOpenError ? err.reason : null;
      setError(reason === 'wrong-code' ? strings.wrongRecoveryCode : reason === 'no-code' ? strings.recoverNoCode : strings.openFailed);
    }
    setBusy(false);
  }

  async function confirm(k: { vault: Vault }) {
    setBusy(true);
    setError(null);
    try { await props.onDone(k.vault, purge); }
    catch { setBusy(false); setError(strings.rotateSaveFailed); }
  }

  if (kit) {
    return (
      <section className="card fdlg" aria-labelledby="flow-title">
        <header className="fhead"><h1 id="flow-title">{strings.kitTitle}</h1></header>
        <RecoveryKit code={kit.code} busy={busy} error={error} onConfirm={() => void confirm(kit)}
          onCancel={() => { kit.vault.lock(); setKit(null); setError(null); }} />
      </section>
    );
  }
  return (
    <section className="card fdlg" aria-labelledby="flow-title">
      <header className="fhead">
        <p className="eyebrow">{strings.forgotPassword}</p>
        <h1 id="flow-title">{strings.recoverTitle}</h1>
      </header>
      <form className="fcols" onSubmit={(e) => void submit(e)}>
        <div className="fcol">
          <div className="fcard">
            <h2>{strings.flowStepCode}</h2>
            <label>{strings.recoverCodeLabel}
              <input ref={first} className="code-input" {...noSaveProps} value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} />
            </label>
          </div>
          <p className="fnote">{strings.recoverHint}</p>
        </div>
        <div className="fcol">
          <div className="fcard">
            <h2>{strings.flowStepPassword}</h2>
            <NewPasswordFields label={strings.rotNewPassword} password={password} repeat={repeat} disabled={busy} onPassword={setPassword} onRepeat={setRepeat} />
          </div>
          {props.drive !== false && (
            <label className="fcheck">
              <input type="checkbox" checked={purge} disabled={busy} onChange={(e) => setPurge(e.target.checked)} />
              <span>{strings.rotPurgeLabel}<small>{strings.rotPurgeHint}</small></span>
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">{strings.kdfHint}</p>}
          <div className="modal-acts">
            <button type="button" onClick={props.onBack} disabled={busy}>{strings.recoverBack}</button>
            <button type="submit" className="primary" disabled={!ready}>{busy ? strings.opening : strings.recoverSubmit}</button>
          </div>
        </div>
      </form>
    </section>
  );
}
