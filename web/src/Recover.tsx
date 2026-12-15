// «Забыли пароль?» (ADR 0008 §2, decisions 4 and 6): the recovery code opens the vault, a new master password is mandatory,
// the rotation makes a new code, and the new kit is shown before anything is persisted.
import { useState, type FormEvent } from 'react';
import type { Vault } from 'sanduq-core/src/sanduq';
import { Logo } from './Logo';
import { NewPasswordFields, newPasswordOk, noSaveProps } from './PasswordFields';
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
      <section className="card" aria-labelledby="flow-title">
        <h1 id="flow-title">{strings.kitTitle}</h1>
        <RecoveryKit code={kit.code} busy={busy} error={error} onConfirm={() => void confirm(kit)}
          onCancel={() => { kit.vault.lock(); setKit(null); setError(null); }} />
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="flow-title">
      <Logo size={72} />
      <h1 id="flow-title">{strings.recoverTitle}</h1>
      <form onSubmit={(e) => void submit(e)}>
        <p>{strings.recoverHint}</p>
        <label>{strings.recoverCodeLabel}
          <input {...noSaveProps} value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} />
        </label>
        <NewPasswordFields label={strings.rotNewPassword} password={password} repeat={repeat} disabled={busy} onPassword={setPassword} onRepeat={setRepeat} />
        {props.drive !== false && (<>
          <label className="inline">
            <input type="checkbox" checked={purge} disabled={busy} onChange={(e) => setPurge(e.target.checked)} /> {strings.rotPurgeLabel}
          </label>
          <p className="hint">{strings.rotPurgeHint}</p>
        </>)}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={!ready}>{busy ? strings.opening : strings.recoverSubmit}</button>
        {busy && <p role="status">{strings.kdfHint}</p>}
        <button type="button" onClick={props.onBack} disabled={busy}>{strings.recoverBack}</button>
      </form>
    </section>
  );
}
