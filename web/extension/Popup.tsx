import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Vault, VaultEntry } from 'sanduq-core/src/sanduq';
import { totpCode } from 'sanduq-core/src/totp';
import { Logo } from '../src/Logo';
import { noSaveProps } from '../src/PasswordFields';
import { Select } from '../src/Select';
import { Avatar } from '../src/main/avatar';
import { ClearSearch } from '../src/main/ClearSearch';
import { Icon, type IconName } from '../src/main/Icon';
import { VaultOpenError, generateForOpenVault, type VaultService } from '../src/vault/vaultService';
import { strings } from '../src/strings';
import { Ask } from './Ask';
import { HintSettings } from './HintSettings';
import type { Answer, Message } from './background';
import { fillNewPassword, fillTab, readTab, siteOf, type PageLogin } from './fill';
import { hintedPage } from './hint';
import { SITE_ORIGIN } from './manifest';
import { entriesFor } from './match';
import { DEFAULT_LOCK_MIN, local, lock, openVault, session, signOut, unlock, type LocalData, type NewLogin, type SessionData, type SyncError } from './store';

const STALE_MS = 10 * 60_000;
/** Search over a big vault: the popup shows the first ones, the query narrows the rest. */
const MAX_ROWS = 50;
/** Opened from the icon on a page (ADR 0015): the page knows when, so a click that was meant for the page must not fill. */
const CALM_MS = 500;

const LOCK_OPTIONS = [
  { value: '5', label: 'через 5 минут простоя' },
  { value: '15', label: 'через 15 минут простоя' },
  { value: '60', label: 'через час простоя' },
  { value: '0', label: 'только вместе с экраном' },
];

const ERRORS: Partial<Record<SyncError, string>> = {
  'no-file': 'В этом Google Drive нет хранилища Sanduq. Проверьте, тот ли это аккаунт, или создайте хранилище на сайте.',
  'bad-file': 'Файл в Drive повреждён. Показана прошлая копия.',
  offline: 'Нет связи с Google Drive. Показана прошлая копия.',
  'update-required': 'Хранилище сохранено более новой версией Sanduq. Обновите расширение.',
  'different-vault': 'В этом Google Drive другое хранилище. Несохранённые записи остались только здесь: войдите в прежний аккаунт Google.',
  network: 'Нет связи с Google.',
  revoked: 'Доступ к Google Drive отозван. Войдите в Google ещё раз.',
  'access-denied': 'Вы не разрешили доступ к Google Drive.',
  'scope-denied': 'Без доступа к Google Drive хранилище не открыть. Войдите ещё раз и поставьте галочку «Google Диск».',
};
const errorText = (e: SyncError) => ERRORS[e] ?? 'Не удалось подключиться к Google. Попробуйте ещё раз.';

const send = (m: Message): Promise<Answer> => (chrome.runtime.sendMessage(m) as Promise<Answer>).catch(() => 'failed');
const syncNow = () => void send({ type: 'sync', byHand: true });

const time = (iso: string) => new Date(iso).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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
  if (!data.key) return <Unlock json={data.json} data={data} vaults={vaults} />;
  return <Entries data={data} />;
}

const LeaveAnyway = ({ onNo }: { onNo: () => void }) => (
  <Ask label="Выход" yes="Выйти и потерять" onYes={() => void signOut()} onNo={onNo}>
    Есть записи, которые ещё не отправлены в Google Drive. После выхода они пропадут.
  </Ask>
);

function PasswordInput({ value, onChange, label, focus, readOnly, children }: {
  value: string; onChange: (v: string) => void; label: string; focus?: boolean; readOnly?: boolean; children?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="pw-field">
      <input autoFocus={focus} type={shown ? 'text' : 'password'} {...noSaveProps} aria-label={label} placeholder={label}
        value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="eye" aria-label={shown ? strings.hidePassword : strings.showPassword} aria-pressed={shown} onClick={() => setShown(!shown)}>
        <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
      </button>
      {children}
    </div>
  );
}

function Connect({ data }: { data: SessionData }) {
  return (
    <main className="vault-screen ext center">
      <Logo size={56} />
      <h1>Sanduq</h1>
      <p className="hint">Войдите в Google, где лежит ваше хранилище. Расширению доступен только файл Sanduq.</p>
      {data.error && <p role="alert">{errorText(data.error)}</p>}
      <button type="button" className="primary" onClick={syncNow}>Войти в Google</button>
      <a href={SITE_ORIGIN} target="_blank" rel="noopener noreferrer">Ещё нет хранилища? Создать</a>
    </main>
  );
}

function Unlock({ json, data, vaults }: { json: string; data: LocalData & SessionData; vaults: VaultService }) {
  const [leaving, setLeaving] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      await unlock(json, password, vaults);
    } catch (e) {
      setError(e instanceof VaultOpenError && e.reason === 'wrong-password' ? strings.wrongPassword : strings.openFailed);
      setBusy(false);
      form.current?.querySelector('input')?.select();
    }
  }
  return (
    <main className="vault-screen ext center">
      <Logo size={56} />
      <h1>Sanduq</h1>
      <form ref={form} onSubmit={(e) => void submit(e)}>
        <PasswordInput focus label={strings.masterPassword} value={password} readOnly={busy} onChange={setPassword} />
        {error && <p role="alert">{error}</p>}
        {!error && data.error && <p role="alert">{errorText(data.error)}</p>}
        <button type="submit" className="primary" disabled={busy || password === ''}>{busy ? 'Открываю…' : 'Открыть'}</button>
      </form>
      <div className="links">
        <button type="button" className="linkbtn" onClick={syncNow}>Обновить из Drive</button>
        <button type="button" className="linkbtn" onClick={() => (data.sync?.dirty ? setLeaving(true) : void signOut())}>Выйти</button>
      </div>
      {leaving && <LeaveAnyway onNo={() => setLeaving(false)} />}
    </main>
  );
}

/** `old`: the entries of this site; one with the same login is offered for an update instead of a second copy. */
function Save({ origin, page, old, onSave, onClose }: {
  origin: string; page: PageLogin; old: VaultEntry[]; onSave: (login: NewLogin, generated: boolean, id?: string) => Promise<boolean>; onClose: () => void;
}) {
  const [title, setTitle] = useState(new URL(origin).hostname.replace(/^www\./, ''));
  const [username, setUsername] = useState(page.username);
  const [password, setPassword] = useState(page.password);
  const [generated, setGenerated] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const same = old.find((e) => e.username.trim().toLowerCase() === username.trim().toLowerCase());
  async function save(id?: string) {
    setBusy(true);
    setError('');
    if (await onSave({ title: title.trim() || origin, username: username.trim(), password, url: origin }, password === generated, id)) return;
    setBusy(false);
    setError('Не удалось сохранить. Пароль на страницу не вставлен.');
  }
  return (
    <main className="vault-screen ext">
      <h1>Сохранить вход</h1>
      <form onSubmit={(e) => { e.preventDefault(); void save(same?.id); }}>
        <label>Название<input {...noSaveProps} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Логин<input {...noSaveProps} autoFocus={!username} value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <PasswordInput label="Пароль" value={password} onChange={setPassword}>
          <button type="button" className="eye" aria-label="Сгенерировать пароль" title="Сгенерировать пароль"
            onClick={() => { const p = generateForOpenVault({}); setPassword(p); setGenerated(p); }}><Icon name="dice" size={18} /></button>
        </PasswordInput>
        {password !== '' && password === generated && <p className="hint">Новый пароль сохранится и вставится на страницу.</p>}
        {same && <p className="hint">Для этого логина уже есть запись «{same.title}».</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || password === '' || same?.password === password}>
          {same ? (same.password === password ? 'Уже сохранено' : 'Обновить пароль') : 'Сохранить'}
        </button>
        {same && <button type="button" className="btn" disabled={busy || password === ''} onClick={() => void save()}>Сохранить как новую запись</button>}
        <button type="button" className="btn" onClick={onClose}>Отмена</button>
      </form>
    </main>
  );
}

/** The master password changed on another device while entries wait here. */
function MergePassword() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    const r = await send({ type: 'merge', password });
    setBusy(false);
    if (r !== 'ok') setError(r === 'wrong' ? strings.wrongPassword : 'Не получилось. Проверьте связь и попробуйте ещё раз.');
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <p>Мастер-пароль сменили на другом устройстве. Введите новый, чтобы отправить сохранённые здесь записи.</p>
      <PasswordInput label="Новый мастер-пароль" value={password} onChange={setPassword} readOnly={busy} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy || password === ''}>Отправить</button>
    </form>
  );
}

/** Another program or the browser may own the keys: then Chrome assigns nothing and says nothing. */
function Shortcut() {
  const [keys, setKeys] = useState<string | null>(null);
  useEffect(() => void chrome.commands.getAll().then((all) => setKeys(all.find((c) => c.name === 'fill')?.shortcut ?? '')), []);
  if (keys === null) return null;
  if (keys) return <p className="hint">Заполнить без этого окна: <b>{keys}</b></p>;
  return <button type="button" className="linkbtn" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Назначить сочетание клавиш для заполнения</button>;
}

function Entries({ data }: { data: LocalData & SessionData }) {
  const [vault, setVault] = useState<Vault | null>(null);
  const [tab, setTab] = useState<{ id: number; origin: string | null; loading: boolean } | null>(null);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [foreign, setForeign] = useState<VaultEntry | null>(null);
  const [saving, setSaving] = useState<PageLogin | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [hintSettings, setHintSettings] = useState(false);
  const hinted = useMemo(hintedPage, []);
  const shownAt = useRef(0);
  const dirty = data.sync?.dirty === true;

  useEffect(() => {
    let live = true;
    void openVault().then((v) => { if (live) setVault(v); });
    return () => { live = false; };
  }, [data.json, data.key]);
  useEffect(() => {
    const tabs = hinted
      ? chrome.tabs.get(hinted.tab).then((t) => [t], () => [{ id: hinted.tab } as chrome.tabs.Tab]) // the tab is closed: not a site
      : chrome.tabs.query({ active: true, currentWindow: true });
    void tabs.then(([t]) => {
      if (t?.id !== undefined) setTab({ id: t.id, origin: siteOf(t), loading: t.status === 'loading' });
    });
    if (dirty || Date.now() - Date.parse(data.sync?.lastSyncedAt ?? '1970') > STALE_MS) void send({ type: 'sync', byHand: false });
  }, []);

  const origin = tab?.origin ?? null;
  const own = useMemo(() => entriesFor(vault?.entriesList ?? [], origin), [vault, origin]);
  const rows = query.trim() ? vault?.search(query) ?? [] : own;
  const ready = vault !== null && tab !== null;
  useEffect(() => {
    const now = () => { shownAt.current = performance.now(); };
    now();
    window.addEventListener('focus', now); // a window of the page lay over ours and was clicked through
    return () => window.removeEventListener('focus', now);
  }, [ready]);
  if (!vault || !tab) return <main className="vault-screen ext" aria-busy="true" />;

  async function fill(e: VaultEntry) {
    if (hinted && performance.now() - shownAt.current < CALM_MS) return setNote('Проверьте адрес сайта и нажмите ещё раз.');
    if (!origin) return setNote('На этой странице заполнить нельзя. Скопируйте логин и пароль.');
    if (!own.includes(e) && foreign !== e) return setForeign(e);
    setForeign(null);
    if (await fillTab(tab!.id, origin, e, hinted?.doc)) window.close();
    else setNote(hinted ? 'Не вышло: полей для входа нет или страница уже другая. Нажмите значок на ней ещё раз.' : 'Не нашёл на странице поля для входа. Скопируйте логин и пароль.');
  }
  async function save(login: NewLogin, generated: boolean, id?: string): Promise<boolean> {
    if (await send({ type: 'save', login, id }) !== 'ok') return false;
    // Only now, when the vault has it: a password must never be on the site and nowhere else.
    const filled = generated && await fillNewPassword(tab!.id, origin!, login, hinted?.doc);
    setSaving(null);
    setNote(!generated || filled ? 'Сохранено.' : 'Сохранено, но вставить на страницу не вышло. Скопируйте пароль.');
    return true;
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
          <Avatar className="av" id={e.id} title={e.title} icon={e.icon} />
          <span className="names"><b>{e.title}</b><span>{e.username || 'без логина'}</span></span>
        </button>
        {e.username && act('user', 'Копировать логин', () => void copy(e.username, strings.loginCopied, false))}
        {e.password && act('key', 'Копировать пароль', () => void copy(e.password, `${strings.passwordCopied}. Очищу через 30 с`, true))}
        {totpCode(e.totp) && act('clock', 'Копировать код', () => void copy(totpCode(e.totp)!.code, `${strings.totpCopied}. Очищу через 30 с`, true))}
      </li>
    );
  };

  if (saving && origin) return <Save origin={origin} page={saving} old={own} onSave={save} onClose={() => setSaving(null)} />;
  if (hintSettings) return <HintSettings origin={origin} onClose={() => setHintSettings(false)} />;
  return (
    <main className="vault-screen ext">
      <div className="searchbox">
        <Icon name="search" size={17} />
        <input className="search" type="search" autoFocus {...noSaveProps} aria-label="Поиск" placeholder="Поиск по хранилищу" value={query}
          onChange={(e) => { setQuery(e.target.value); setForeign(null); }} />
        <ClearSearch value={query} onClear={() => { setQuery(''); setForeign(null); }} />
      </div>
      <h2>{query.trim() ? 'Найдено' : origin ? new URL(origin).host : tab.loading ? 'Загрузка…' : 'Не сайт'}</h2>
      {rows.length > 0
        ? <ul>{rows.slice(0, MAX_ROWS).map(row)}</ul>
        : <p className="hint">{query.trim() ? 'Ничего не найдено.' : origin ? 'Для этого сайта записей нет. Найдите нужную поиском.' : tab.loading ? 'Страница ещё загружается. Откройте это окно снова, когда она появится.' : 'Откройте сайт, чтобы заполнить вход, или найдите запись поиском.'}</p>}
      {rows.length > MAX_ROWS && <p className="hint">Показаны первые {MAX_ROWS} из {rows.length}. Уточните поиск.</p>}
      {foreign && (
        <Ask label="Другой сайт" yes="Заполнить" onYes={() => void fill(foreign)} onNo={() => setForeign(null)}>
          «{foreign.title}» сохранена не для <b>{origin}</b>. Если вы не уверены, что это тот самый сайт, не заполняйте.
        </Ask>
      )}
      {/* Never on our own site: the password typed there is the master password. */}
      {origin && origin !== SITE_ORIGIN && !query.trim() && (
        <button type="button" className="btn" onClick={() => void readTab(tab.id, origin, hinted?.doc).then(setSaving)}><Icon name="plus" size={17} />Сохранить вход для этого сайта</button>
      )}
      <p className="note" role="status">{note}</p>
      {data.error === 'needs-password' ? <MergePassword /> : data.error && <p role="alert">{errorText(data.error)}</p>}
      {leaving && <LeaveAnyway onNo={() => setLeaving(false)} />}
      <footer>
        <Shortcut />
        <button type="button" className="linkbtn" onClick={() => setHintSettings(true)}>Значок в полях входа</button>
        <div>
          <span className="hint">{dirty ? 'Ещё не отправлено в Drive' : `Обновлено ${data.sync?.lastSyncedAt ? time(data.sync.lastSyncedAt) : '—'}`}</span>
          <button type="button" className="ibtn" aria-label="Обновить из Drive" title="Обновить из Drive" onClick={syncNow}><Icon name="sync" size={17} /></button>
          <button type="button" className="ibtn" aria-label="Выйти" title="Выйти и удалить копию из браузера" onClick={() => (dirty ? setLeaving(true) : void signOut())}><Icon name="logout" size={17} /></button>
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
