import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteVaultStorage, RemoteFileInfo } from 'sanduq-sync/src/syncTypes';
import type { GoogleAuthReason, GooglePrompt } from './google/GoogleAuth';
import { GoogleAuthError } from './google/GoogleAuth';
import { strings } from './strings';
import { MainScreen } from './main/MainScreen';
import { VaultOpenError, type VaultService } from './vault/vaultService';

/** Same limit as mobile (MIN_MASTER_PASSWORD_LENGTH). */
export const MIN_MASTER_PASSWORD_LENGTH = 12;
const SLOW_KDF_HINT_MS = 1500;

/** The browser must not offer to save the master password (SECURITY.md §4.2). */
const noSaveProps = {
  autoComplete: 'off',
  spellCheck: false,
  translate: 'no',
  'data-1p-ignore': true,
  'data-lpignore': 'true',
} as const;

export interface AuthPort {
  signIn(prompt?: GooglePrompt): Promise<void>;
  cancel(): void;
}

export interface FlowDeps {
  auth: AuthPort | null;
  remote: RemoteVaultStorage;
  vaults: VaultService;
}

type Stage =
  | { name: 'signed-out'; status: 'idle' | 'waiting' | GoogleAuthReason }
  | { name: 'searching' }
  | { name: 'search-failed' }
  | { name: 'create' }
  | { name: 'unlock'; json: string; info: RemoteFileInfo }
  | { name: 'open'; vault: Vault };

export function VaultFlow({ deps }: { deps: FlowDeps }) {
  const { auth, remote, vaults } = deps;
  const [stage, setStage] = useState<Stage>({ name: 'signed-out', status: 'idle' });
  // The key lives in the Vault object in tab memory only (SECURITY.md §4.2).

  function search() {
    setStage({ name: 'searching' });
    (async () => {
      const info = await remote.getInfo();
      if (info === null) return setStage({ name: 'create' });
      const { json } = await remote.download();
      setStage({ name: 'unlock', json, info });
    })().catch((e: unknown) =>
      setStage(e instanceof GoogleAuthError ? { name: 'signed-out', status: e.reason } : { name: 'search-failed' }),
    );
  }

  function signIn() {
    if (!auth) return;
    const retry = stage.name === 'signed-out' && stage.status === 'scope-denied' ? 'consent' : undefined;
    setStage({ name: 'signed-out', status: 'waiting' });
    // The popup opens synchronously inside signIn(), i.e. inside the click.
    auth.signIn(retry).then(search, (e: unknown) =>
      setStage({ name: 'signed-out', status: e instanceof GoogleAuthError ? e.reason : 'invalid-token' }),
    );
  }

  switch (stage.name) {
    case 'signed-out': {
      const s = stage.status;
      const message =
        !auth ? strings.signInNotConfigured : s === 'idle' ? null : s === 'waiting' ? strings.signInWaiting : strings[`signIn:${s}`];
      return (
        <section className="card" aria-labelledby="flow-title">
          <img src="/favicon.svg" alt="" width={64} height={64} />
          <h1 id="flow-title">{strings.openVaultTitle}</h1>
          <p>{strings.openVaultHint}</p>
          <button type="button" className="primary" disabled={!auth || s === 'waiting'} onClick={signIn}>
            {strings.signIn}
          </button>
          {s === 'waiting' && (
            <button type="button" onClick={() => auth?.cancel()}>
              {strings.cancel}
            </button>
          )}
          <p role="status">{message}</p>
        </section>
      );
    }
    case 'searching':
      return (
        <section className="card" aria-busy="true">
          <p role="status">{strings.searching}</p>
        </section>
      );
    case 'search-failed':
      return (
        <section className="card">
          <p role="alert">{strings.searchFailed}</p>
          <button type="button" className="primary" onClick={search}>{strings.retry}</button>
        </section>
      );
    case 'create':
      return <CreateScreen remote={remote} vaults={vaults} onDone={(vault) => setStage({ name: 'open', vault })} />;
    case 'unlock':
      return (
        <UnlockScreen
          info={stage.info}
          open={(password) => vaults.open(stage.json, password)}
          onDone={(vault) => setStage({ name: 'open', vault })}
        />
      );
    case 'open': {
      const vault = stage.vault;
      // Lock: drop the key and entries, then back to the unlock screen (re-download keeps the file fresh).
      return <MainScreen vault={vault} onLock={() => { vault.lock(); search(); }} />;
    }
  }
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

function UnlockScreen(props: { info: RemoteFileInfo; open: (password: string) => Promise<Vault>; onDone: (v: Vault) => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const slow = useSlowHint(busy);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || password === '') return;
    const attempt = password;
    setPassword(''); // the field is cleared after each attempt (SECURITY.md §4.2)
    setError(null);
    setBusy(true);
    props.open(attempt).then(props.onDone, (err: unknown) => {
      setBusy(false);
      setError(err instanceof VaultOpenError && err.reason === 'wrong-password' ? strings.wrongPassword : strings.openFailed);
      setTimeout(() => input.current?.focus());
    });
  }

  return (
    <section className="card" aria-labelledby="flow-title">
      <h1 id="flow-title">{strings.unlockTitle(new Date(props.info.modifiedTime))}</h1>
      <form onSubmit={submit}>
        <label>
          {strings.masterPassword}
          <input ref={input} type="password" {...noSaveProps}
            value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="hint">{strings.noSavePasswordHint}</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? strings.opening : strings.open}</button>
        {busy && <p role="status">{slow ? strings.kdfHint : ''}</p>}
      </form>
    </section>
  );
}

function CreateScreen(props: { remote: RemoteVaultStorage; vaults: VaultService; onDone: (v: Vault) => void }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'deriving' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);
  // A vault that was created but not uploaded yet (upload failed): retry uploads the same file, not a new key.
  const pending = useRef<{ json: string; vault: Vault } | null>(null);
  const slow = useSlowHint(phase === 'deriving');

  const tooShort = password !== '' && password.length < MIN_MASTER_PASSWORD_LENGTH;
  const mismatch = repeat !== '' && repeat !== password;
  const ready = password.length >= MIN_MASTER_PASSWORD_LENGTH && repeat === password && understood && phase === 'idle';

  // Password was cleared after deriving; on an upload retry only the file is needed.
  const canRetry = pending.current !== null && phase === 'idle';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!(ready || canRetry)) return;
    setError(null);
    try {
      if (!pending.current) {
        setPhase('deriving');
        const attempt = password;
        setPassword('');
        setRepeat('');
        pending.current = await props.vaults.create(attempt);
      }
      setPhase('saving');
      await props.remote.upload(pending.current.json, null);
      props.onDone(pending.current.vault);
    } catch {
      setPhase('idle');
      setError(pending.current ? strings.saveFailed : strings.openFailed);
    }
  }

  return (
    <section className="card" aria-labelledby="flow-title">
      <h1 id="flow-title">{strings.createTitle}</h1>
      <form onSubmit={submit}>
        <label>
          {strings.masterPassword}
          <input type="password" {...noSaveProps} value={password}
            disabled={phase !== 'idle'} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="hint">{strings.noSavePasswordHint}</p>
        {tooShort && <p role="alert">{strings.passwordTooShort}</p>}
        <label>
          {strings.repeatPassword}
          <input type="password" {...noSaveProps} value={repeat}
            disabled={phase !== 'idle'} onChange={(e) => setRepeat(e.target.value)} />
        </label>
        {mismatch && <p role="alert">{strings.passwordMismatch}</p>}
        <p>{strings.noRecoveryWarning}</p>
        <label>
          <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          {strings.understood}
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={!(ready || canRetry)}>{strings.createVault}</button>
        {phase !== 'idle' && (
          <p role="status">{phase === 'saving' ? strings.saving : slow ? strings.kdfHint : strings.creating}</p>
        )}
      </form>
    </section>
  );
}
