import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Vault, VaultEntry } from 'sanduq-core/src/sanduq';
import { totpCode } from 'sanduq-core/src/totp';
import { Logo } from '../src/Logo';
import { noSaveProps } from '../src/PasswordFields';
import { Select } from '../src/Select';
import { avatarColor } from '../src/main/avatar';
import { Icon, type IconName } from '../src/main/Icon';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { strings } from '../src/strings';
import type { Message } from './background';
import { fillTab, pageOrigin } from './fill';
import { SITE_ORIGIN } from './manifest';
import { entriesFor } from './match';
import { DEFAULT_LOCK_MIN, local, lock, openVault, session, signOut, unlock, type LocalData, type SessionData, type SyncError } from './store';

const STALE_MS = 10 * 60_000;
/** Search over a big vault: the popup shows the first ones, the query narrows the rest. */
const MAX_ROWS = 50;

const LOCK_OPTIONS = [
  { value: '5', label: 'через 5 минут простоя' },
  { value: '15', label: 'через 15 минут простоя' },
  { value: '60', label: 'через час простоя' },
  { value: '0', label: 'с экраном или при закрытии браузера' },
];

const ERRORS: Partial<Record<SyncError, string>> = {
  'no-file': 'В этом Google Drive нет хранилища Sanduq. Проверьте, тот ли это аккаунт, или создайте хранилище на сайте.',
  'bad-file': 'Файл в Drive повреждён. Показана прошлая копия.',
  offline: 'Нет связи с Google Drive. Показана прошлая копия.',
  network: 'Нет связи с Google.',
  revoked: 'Доступ к Google Drive отозван. Войдите в Google ещё раз.',
  'access-denied': 'Вы не разрешили доступ к Google Drive.',
  'scope-denied': 'Без доступа к Google Drive хранилище не открыть. Войдите ещё раз и поставьте галочку «Google Диск».',
};
const errorText = (e: SyncError) => ERRORS[e] ?? 'Не удалось подключиться к Google. Попробуйте ещё раз.';

const send = (m: Message) => void chrome.runtime.sendMessage(m).catch(() => undefined);

const time = (ms: number) => new Date(ms).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Popup({ vaults }: { vaults: VaultService }) {
  const [data, setData] = useState<(LocalData & SessionData) | null>(null);
  useEffect(() => {
    const read = () => void Promise.all([local.get(), session.get()]).then(([l, s]) => setData({ ...l, ...s }));
    read();
    chrome.storage.onChanged.addListener(read);
    return () => chrome.storage.onChanged.removeListener(read);
  }, []);

  if (!data) return null;
  if (!data.json) return <Connect data={data} />;
  if (!data.key) return <Unlock json={data.json} error={data.error} vaults={vaults} />;
  return <Entries data={data} />;
}

function Connect({ data }: { data: SessionData }) {
  return (
    <main className="vault-screen ext center">
      <Logo size={56} />
      <h1>Sanduq</h1>
      <p className="hint">Войдите в Google, где лежит ваше хранилище. Расширение увидит только файл Sanduq и только читает его.</p>
      {data.error && <p role="alert">{errorText(data.error)}</p>}
      <button type="button" className="primary" onClick={() => send('syncNow')}>Войти в Google</button>
      <a href={SITE_ORIGIN} target="_blank" rel="noopener noreferrer">Ещё нет хранилища? Создать</a>
    </main>
  );
}

function Unlock({ json, error: syncError, vaults }: { json: string; error?: SyncError; vaults: VaultService }) {
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      await unlock(json, password, vaults);
    } catch (e) {
      setError(e instanceof VaultOpenError && e.reason === 'wrong-password' ? strings.wrongPassword : strings.openFailed);
      setBusy(false);
      input.current?.select();
    }
  }
  return (
    <main className="vault-screen ext center">
      <Logo size={56} />
      <h1>Sanduq</h1>
      <form onSubmit={(e) => void submit(e)}>
        <div className="pw-field">
          <input ref={input} autoFocus type={shown ? 'text' : 'password'} {...noSaveProps} aria-label={strings.masterPassword} placeholder={strings.masterPassword}
            value={password} readOnly={busy} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="eye" aria-label={shown ? strings.hidePassword : strings.showPassword} aria-pressed={shown} onClick={() => setShown(!shown)}>
            <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!error && syncError && <p role="alert">{errorText(syncError)}</p>}
        <button type="submit" className="primary" disabled={busy || password === ''}>{busy ? 'Открываю…' : 'Открыть'}</button>
      </form>
      <div className="links">
        <button type="button" className="linkbtn" onClick={() => send('syncNow')}>Обновить из Drive</button>
        <button type="button" className="linkbtn" onClick={() => void signOut()}>Выйти</button>
      </div>
    </main>
  );
}

function Entries({ data }: { data: LocalData & SessionData }) {
  const [vault, setVault] = useState<Vault | null>(null);
  const [tab, setTab] = useState<{ id: number; origin: string | null } | null>(null);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [foreign, setForeign] = useState<VaultEntry | null>(null);

  useEffect(() => {
    let live = true;
    void openVault().then((v) => { if (live) setVault(v); });
    return () => { live = false; };
  }, [data.json, data.key]);
  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(async ([t]) => {
      if (t?.id !== undefined) setTab({ id: t.id, origin: await pageOrigin(t.id) });
    });
    if (Date.now() - (data.syncedAt ?? 0) > STALE_MS) send('sync');
  }, []);

  const origin = tab?.origin ?? null;
  const own = useMemo(() => entriesFor(vault?.entriesList ?? [], origin), [vault, origin]);
  const rows = query.trim() ? vault?.search(query) ?? [] : own;
  if (!vault || !tab) return <main className="vault-screen ext" aria-busy="true" />;

  async function fill(e: VaultEntry) {
    if (!origin) return setNote('На этой странице заполнить нельзя. Скопируйте логин и пароль.');
    if (!own.includes(e) && foreign !== e) return setForeign(e);
    setForeign(null);
    if (await fillTab(tab!.id, origin, e)) window.close();
    else setNote('Не нашёл на странице поля для входа. Скопируйте логин и пароль.');
  }
  async function copy(text: string, done: string, secret: boolean) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return setNote(strings.copyFailed);
    }
    // A pending wipe of an older password must not erase the login that replaced it.
    if (secret) await chrome.alarms.create('clipboard', { delayInMinutes: 0.5 });
    else await chrome.alarms.clear('clipboard');
    setNote(done);
  }

  const row = (e: VaultEntry): ReactNode => {
    const act = (icon: IconName, label: string, onClick: () => void) => (
      <button type="button" className="ibtn" aria-label={`${label}: ${e.title}`} title={label} onClick={onClick}><Icon name={icon} size={17} /></button>
    );
    return (
      <li key={e.id}>
        <button type="button" className="entry" title="Заполнить на странице" onClick={() => void fill(e)}>
          <span className="av" style={{ background: avatarColor(e.id) }} aria-hidden="true">{(e.title[0] ?? '?').toUpperCase()}</span>
          <span className="names"><b>{e.title}</b><span>{e.username || 'без логина'}</span></span>
        </button>
        {e.username && act('user', 'Копировать логин', () => void copy(e.username, strings.loginCopied, false))}
        {e.password && act('key', 'Копировать пароль', () => void copy(e.password, `${strings.passwordCopied}. Очищу через 30 с`, true))}
        {totpCode(e.totp) && act('clock', 'Копировать код', () => void copy(totpCode(e.totp)!.code, `${strings.totpCopied}. Очищу через 30 с`, true))}
      </li>
    );
  };

  return (
    <main className="vault-screen ext">
      <div className="searchbox">
        <Icon name="search" size={17} />
        <input className="search" type="search" autoFocus {...noSaveProps} aria-label="Поиск" placeholder="Поиск по хранилищу" value={query}
          onChange={(e) => { setQuery(e.target.value); setForeign(null); }} />
      </div>
      <h2>{query.trim() ? 'Найдено' : origin ? new URL(origin).host : 'Не сайт'}</h2>
      {rows.length > 0
        ? <ul>{rows.slice(0, MAX_ROWS).map(row)}</ul>
        : <p className="hint">{query.trim() ? 'Ничего не найдено.' : origin ? 'Для этого сайта записей нет. Найдите нужную поиском.' : 'Откройте сайт, чтобы заполнить вход, или найдите запись поиском.'}</p>}
      {rows.length > MAX_ROWS && <p className="hint">Показаны первые {MAX_ROWS} из {rows.length}. Уточните поиск.</p>}
      {foreign && (
        <div className="foreign" role="alertdialog" aria-label="Другой сайт">
          <p>«{foreign.title}» сохранена не для <b>{origin}</b>. Если вы не уверены, что это тот самый сайт, не заполняйте.</p>
          <div>
            <button type="button" className="btn" autoFocus onClick={() => setForeign(null)}>Отмена</button>
            <button type="button" className="btn danger" onClick={() => void fill(foreign)}>Заполнить</button>
          </div>
        </div>
      )}
      <p className="note" role="status">{note}</p>
      {data.error && <p role="alert">{errorText(data.error)}</p>}
      <footer>
        <div>
          <span className="hint">Обновлено {data.syncedAt ? time(data.syncedAt) : '—'}</span>
          <button type="button" className="ibtn" aria-label="Обновить из Drive" title="Обновить из Drive" onClick={() => send('syncNow')}><Icon name="sync" size={17} /></button>
          <button type="button" className="ibtn" aria-label="Выйти" title="Выйти и удалить копию из браузера" onClick={() => void signOut()}><Icon name="logout" size={17} /></button>
          <button type="button" className="ibtn" aria-label="Заблокировать" title="Заблокировать" onClick={() => void lock()}><Icon name="lock" size={17} /></button>
        </div>
        <div>
          <span className="hint">Блокировать</span>
          <Select ariaLabel="Блокировать" value={String(data.lockMin ?? DEFAULT_LOCK_MIN)} options={LOCK_OPTIONS} onChange={(v) => void local.set({ lockMin: Number(v) })} />
        </div>
      </footer>
    </main>
  );
}
