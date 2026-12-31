// «Прошлые версии» (UI.md §5.15, SYNC.md): Drive revisions of the vault file. A version opens read-only as a separate Vault that is
// locked when the view closes; entries come back from it as ordinary edits. Passwords live only in the input.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { VersionItem } from 'sanduq-core/src/restore';
import type { RemoteVersion, SyncStatus, VersionList, VersionOpen } from 'sanduq-sync/src/syncTypes';
import { noSaveProps, useRefocus } from '../PasswordFields';
import { strings } from '../strings';
import { Confirm, Dialog } from './Editor';

export interface VersionSource {
  list(): Promise<VersionList>;
  /** Without a password: the open vault's own keys. */
  open(version: RemoteVersion, password?: string): Promise<VersionOpen>;
}

export interface VersionsPort extends VersionSource {
  compare(version: Vault): VersionItem[];
  /** Puts the entries back as new edits and saves; rejects when the vault could not be saved. Returns the count. */
  restore(version: Vault, ids: string[]): Promise<number>;
  /** Replaces the broken Drive file (remoteCorrupted). Null: failed. */
  repair(): Promise<SyncStatus | null>;
}

type OpenError = keyof typeof strings.versionOpenError;
const when = (v: RemoteVersion) => new Date(v.modifiedTime).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });

/** The list, then the password when this vault's keys do not fit. `onOpened` owns the vault; its rejection is shown here. */
function VersionPicker({ source, onOpened }: { source: VersionSource; onOpened: (vault: Vault, version: RemoteVersion, otherVault: boolean) => void | Promise<void> }) {
  const [list, setList] = useState<VersionList | 'loading' | 'failed'>('loading');
  const [asking, setAsking] = useState<RemoteVersion | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRefocus(error);
  const live = useRef(true);
  const latest = useRef(source);
  latest.current = source;
  const load = () => {
    setList('loading');
    latest.current.list().then((l) => { if (live.current) setList(l); }, () => { if (live.current) setList('failed'); });
  };
  useEffect(() => {
    live.current = true;
    load();
    return () => { live.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per dialog; «Попробовать снова» reloads

  async function open(version: RemoteVersion, attempt?: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await source.open(version, attempt);
      if (r.status === 'opened') {
        if (!live.current) return r.vault.lock(); // closed or locked meanwhile
        try { await onOpened(r.vault, version, r.otherVault); } catch (e) { r.vault.lock(); throw e; }
        return;
      }
      if (!live.current) return;
      if (r.status === 'needsPassword') setAsking(version);
      else setError(r.status === 'wrongPassword' ? strings.wrongPassword : strings.versionOpenError[r.status]);
    } catch {
      if (live.current) setError(strings.versionOpenError.failed);
    } finally {
      if (live.current) setBusy(false);
    }
  }

  if (asking) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      if (busy || password === '') return;
      setPassword('');
      void open(asking, password);
    };
    return (
      <form className="ver-pw" onSubmit={submit}>
        <p>{strings.versionFrom(when(asking))}. {strings.versionPwHint}</p>
        <label>{strings.masterPassword}
          <input ref={input} autoFocus type="password" {...noSaveProps} value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="modal-acts">
          <button type="button" disabled={busy} onClick={() => { setAsking(null); setPassword(''); setError(null); }}>{strings.versionBack}</button>
          <button type="submit" className="primary" disabled={busy || password === ''}>{busy ? strings.opening : strings.open}</button>
        </div>
      </form>
    );
  }
  if (list === 'loading') return <p role="status">{strings.versionsLoading}</p>;
  if (list === 'failed' || list.status !== 'ok') {
    const kind: OpenError = list === 'failed' ? 'offline' : list.status as Exclude<VersionList['status'], 'ok'>;
    return (
      <>
        <p role="alert">{strings.versionOpenError[kind]}</p>
        <div className="modal-acts"><button type="button" onClick={load}>{strings.retry}</button></div>
      </>
    );
  }
  if (list.versions === null) return <p role="status">{strings.versionsNoFile}</p>;
  if (list.versions.every((v) => v.current)) return <p role="status">{strings.versionsEmpty}</p>;
  return (
    <>
      <p>{strings.versionsIntro}</p>
      <ul className="ver-list" aria-label={strings.versionsTitle}>
        {list.versions.map((v) => (
          <li key={v.id}>
            <button type="button" disabled={busy || v.current} onClick={() => void open(v)}>{when(v)}{v.current && <small>{strings.versionsCurrent}</small>}</button>
          </li>
        ))}
      </ul>
      {busy && <p role="status">{strings.versionsOpening}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
    </>
  );
}

function EntryDetails({ item }: { item: VersionItem }) {
  const [shown, setShown] = useState(false);
  const e = item.entry;
  const f = strings.versionFields;
  const rows: [string, string][] = [[f.folder, item.folder.join(' › ')], [f.username, e.username], [f.url, e.url], [f.notes, e.notes],
    [f.totp, e.totp === '' ? '' : '••••••'], [f.backupCodes, e.backupCodes.length === 0 ? '' : String(e.backupCodes.length)]];
  return (
    <dl className="ver-fields">
      {e.password !== '' && <div><dt>{f.password}</dt><dd>
        <span className="secret" translate="no">{shown ? e.password : '••••••••'}</span>
        <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? strings.hidePassword : strings.showPassword}</button>
      </dd></div>}
      {rows.filter(([, v]) => v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd translate="no">{v}</dd></div>)}
    </dl>
  );
}

function VersionView({ port, vault, version, otherVault, onBack }: { port: VersionsPort; vault: Vault; version: RemoteVersion; otherVault: boolean; onBack: () => void }) {
  const [items, setItems] = useState(() => port.compare(vault));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const differ = items.filter((i) => i.state !== 'same');
  const changedIn = (ids: string[]) => differ.filter((i) => i.state === 'changed' && ids.includes(i.entry.id)).length;
  const chosen = differ.filter((i) => picked.has(i.entry.id)).map((i) => i.entry.id);

  async function restore(ids: string[]) {
    setConfirm(null);
    setBusy(true);
    let result: { text: string; error: boolean };
    try { result = { text: strings.versionRestored(await port.restore(vault, ids)), error: false }; }
    catch { result = { text: strings.versionRestoreFailed, error: true }; }
    if (!live.current) return;
    setItems(port.compare(vault));
    setPicked(new Set());
    setMessage(result);
    setBusy(false);
  }
  const ask = (ids: string[]) => (changedIn(ids) > 0 ? setConfirm(ids) : void restore(ids));
  // Differences first: they are what the user came for.
  const sorted = [...differ, ...items.filter((i) => i.state === 'same')];
  return (
    <>
      <p><b>{strings.versionFrom(when(version))}</b></p>
      {otherVault && <p className="fnote warn">{strings.versionOther}</p>}
      <p>{items.length === 0 ? strings.versionNoEntries : strings.versionSummary(differ.length - changedIn(differ.map((i) => i.entry.id)), changedIn(differ.map((i) => i.entry.id)))}</p>
      <ul className="ver-list entries" aria-label={strings.versionFrom(when(version))}>
        {sorted.map((i) => {
          const { id, title } = i.entry;
          const name = title || strings.untitled;
          return (
            <li key={id}>
              <div className="ver-row">
                <input type="checkbox" aria-label={strings.versionSelect(name)} disabled={busy || i.state === 'same'} checked={picked.has(id)}
                  onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(id); else n.delete(id); return n; })} />
                <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
                  {name}
                  <small>{strings.versionStates[i.state]}{i.fields.length > 0 && `: ${i.fields.map((f) => strings.versionFields[f]).join(', ')}`}</small>
                </button>
              </div>
              {open === id && <EntryDetails item={i} />}
            </li>
          );
        })}
      </ul>
      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'field-error' : undefined}>{message.text}</p>}
      <div className="modal-acts">
        <button type="button" disabled={busy} onClick={onBack}>{strings.versionBack}</button>
        {differ.length > 0 && <button type="button" disabled={busy} onClick={() => ask(differ.map((i) => i.entry.id))}>{strings.versionRestoreAll(differ.length)}</button>}
        {differ.length > 0 && <button type="button" className="primary" disabled={busy || chosen.length === 0} onClick={() => ask(chosen)}>{strings.versionRestore(chosen.length)}</button>}
      </div>
      {confirm && <Confirm title={strings.versionConfirmTitle} text={strings.versionConfirmText(changedIn(confirm))} yes={strings.versionConfirmYes}
        onNo={() => setConfirm(null)} onYes={() => void restore(confirm)} />}
    </>
  );
}

function Repair({ repair }: { repair: VersionsPort['repair'] }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  async function run() {
    setAsk(false);
    setBusy(true);
    setResult(null);
    const status = await repair();
    if (!live.current) return;
    setBusy(false);
    setResult(repairText(status));
  }
  return (
    <section className="fnote warn" aria-label={strings.repairTitle}>
      <p><b>{strings.repairTitle}</b></p>
      <p>{strings.repairText}</p>
      <div className="modal-acts"><button type="button" className="primary" disabled={busy} onClick={() => setAsk(true)}>{strings.repairRun}</button></div>
      {busy && <p role="status">{strings.repairBusy}</p>}
      {result && <p role="alert">{result}</p>}
      {ask && <Confirm title={strings.repairRun} text={strings.repairConfirm} yes={strings.repairYes} danger onNo={() => setAsk(false)} onYes={() => void run()} />}
    </section>
  );
}

function repairText(status: SyncStatus | null): string {
  switch (status) {
    case 'merged': case 'uploaded': return strings.repairDone;
    case 'remoteChanged': case 'needsPassword': case 'updateRequired': case 'remoteMissing': return strings.repairErrors[status];
    case 'offline': case 'authRequired': case 'accessRevoked': return strings.versionOpenError[status];
    default: return strings.repairErrors.failed;
  }
}

export function VersionsDialog({ port, corrupted = false, onClose }: { port: VersionsPort; /** The Drive file is broken: offer to replace it. */ corrupted?: boolean; onClose: () => void }) {
  const [opened, setOpened] = useState<{ vault: Vault; version: RemoteVersion; otherVault: boolean } | null>(null);
  // The version holds decrypted entries and a key copy: wiped when it is closed, whatever closed it (also the auto-lock).
  useEffect(() => () => opened?.vault.lock(), [opened]);
  // Keeps the result on screen after the repair clears `corrupted`.
  const wasCorrupted = useRef(corrupted);
  if (corrupted) wasCorrupted.current = true;
  return (
    <Dialog title={strings.versionsTitle} size="mid" onEscape={onClose}>
      <div className="xcard ver">
        {opened ? <VersionView port={port} {...opened} onBack={() => setOpened(null)} /> : (
          <>
            {wasCorrupted.current && <Repair repair={port.repair} />}
            <VersionPicker source={port} onOpened={(vault, version, otherVault) => setOpened({ vault, version, otherVault })} />
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Before unlock: the Drive file does not open and there is no local copy. */
export function RecoverFromVersion({ port, onBack, onOpened }: { port: VersionSource; onBack: () => void; /** Makes it the local copy and opens it. */ onOpened: (vault: Vault, version: RemoteVersion) => Promise<void> }) {
  return (
    <section className="card ver" aria-labelledby="flow-title">
      <h1 id="flow-title">{strings.versionsPick}</h1>
      <p>{strings.driveCorrupted}</p>
      <VersionPicker source={port} onOpened={onOpened} />
      <button type="button" className="link" onClick={onBack}>{strings.back}</button>
    </section>
  );
}
