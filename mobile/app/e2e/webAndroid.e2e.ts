// «Правка на вебе видна на Android и наоборот» (ROADMAP W1, R1): боевая сборка веба в Chromium и настоящая сборка синка
// Android-приложения работают с одним общим FakeDrive. Пароли, коды и секреты — тестовые.
import { chromium, type Browser } from 'playwright-core';
import { totpCode } from './totp';
import { startAndroid, type AndroidClient } from './androidClient';
import { FakeDrive } from './fakeDrive';
import { WebClient } from './webClient';

const PASSWORD = 'e2e correct horse battery';
const NEW_PASSWORD = 'e2e another horse battery';
const TOTP_WEB = 'JBSWY3DPEHPK3PXP';
const TOTP_ANDROID = 'otpauth://totp/Work:me?secret=GEZDGNBVGY3TQOJQ&issuer=Work';

let browser: Browser;
let drive: FakeDrive;
let web: WebClient;
let android: AndroidClient;
/** Всё секретное и личное из сценария: в загруженных в Drive файлах этого быть не должно. */
let secrets: string[];

// Прокси никуда не ведёт: всё, что не перехвачено, не уйдёт в сеть даже по ошибке.
beforeAll(async () => { browser = await chromium.launch({ proxy: { server: 'http://127.0.0.1:9' } }); });
afterAll(async () => { await browser?.close(); });

beforeEach(async () => {
  drive = new FakeDrive();
  secrets = [PASSWORD, NEW_PASSWORD];
  android = startAndroid(drive);
  web = await WebClient.start(browser, drive);
});

afterEach(async () => {
  android.store.getState().lock();
  await web.close();
  expect(drive.unexpected).toEqual([]);
  expect(web.problems).toEqual([]);
  expect(drive.uploads.length).toBeGreaterThan(0);
  expect(secrets.filter((s) => drive.uploads.some((u) => u.includes(s)))).toEqual([]);
});

/** Хранилище создано на вебе и открыто на Android: вход в Google, файл найден, мастер-пароль. */
async function pair(): Promise<void> {
  await web.signIn();
  await web.createVault(PASSWORD);
  await openOnAndroid(PASSWORD);
}

async function openOnAndroid(password: string): Promise<void> {
  expect(await android.sync.signInAndProbe()).toEqual({ ok: true, hasRemote: true });
  expect(await android.store.getState().openFromDrive(password)).toEqual({ ok: true });
  await android.synced();
}

async function addOnAndroid(title: string, extra: { username?: string; password?: string } = {}): Promise<void> {
  expect(await android.store.getState().addEntry({ title, ...extra })).toMatchObject({ ok: true });
}

async function editOnAndroid(title: string, change: { username?: string; password?: string }): Promise<void> {
  expect(await android.store.getState().updateEntry({ ...android.entry(title)!, ...change })).toMatchObject({ ok: true });
}

test('создано на вебе → видно на Android; правка на Android → видна на вебе', async () => {
  secrets.push('Почта-e2e', 'web-login', 'web-secret-1', 'android-secret-2');
  await web.signIn();
  await web.createVault(PASSWORD);
  await web.addEntry({ title: 'Почта-e2e', login: 'web-login', password: 'web-secret-1', site: 'https://mail.example.com' });
  await web.sync();

  await openOnAndroid(PASSWORD);
  expect(android.entry('Почта-e2e')).toMatchObject({ username: 'web-login', password: 'web-secret-1', url: 'https://mail.example.com' });

  await editOnAndroid('Почта-e2e', { password: 'android-secret-2' });
  await addOnAndroid('Банк-e2e', { username: 'android-login' });
  await android.synced();

  await web.sync();
  expect(await web.titles()).toEqual(['Банк-e2e', 'Почта-e2e']);
  expect(await web.read('Почта-e2e')).toMatchObject({ login: 'web-login', password: 'android-secret-2' });
  expect(await web.read('Банк-e2e')).toMatchObject({ login: 'android-login' });

  // То же — из файла, а не из памяти: оба клиента закрывают хранилище и открывают его заново из Drive.
  await web.lock();
  await web.unlock(PASSWORD);
  expect(await web.titles()).toEqual(['Банк-e2e', 'Почта-e2e']);
  android.store.getState().lock();
  expect(await android.store.getState().unlock(PASSWORD)).toEqual({ ok: true });
  expect(android.titles()).toEqual(['Банк-e2e', 'Почта-e2e']);
});

test('создано на Android → открывается на вебе', async () => {
  expect(await android.sync.signInAndProbe()).toEqual({ ok: true, hasRemote: false });
  expect(await android.store.getState().createVault(PASSWORD, PASSWORD, true)).toEqual({ ok: true });
  await addOnAndroid('С телефона', { password: 'from-phone' });
  await android.synced();

  await web.signIn();
  await web.submitUnlock('e2e wrong password!');
  await web.page.getByText('Неверный мастер-пароль.').waitFor();
  await web.unlock(PASSWORD);
  expect(await web.read('С телефона')).toMatchObject({ password: 'from-phone' });
});

test('правки разных записей без связи друг с другом сливаются', async () => {
  await pair();
  await web.addEntry({ title: 'Общая A', password: 'a-0' });
  await web.addEntry({ title: 'Общая B', password: 'b-0' });
  await web.sync();
  await android.synced();

  // Ни один клиент ещё не видел правок другого.
  await web.editEntry('Общая A', { password: 'a-web' });
  await editOnAndroid('Общая B', { password: 'b-android' });
  await addOnAndroid('Новая с Android');
  await web.sync();
  await android.synced();
  await web.sync();

  const titles = ['Новая с Android', 'Общая A', 'Общая B'];
  expect(android.titles()).toEqual(titles);
  expect(await web.titles()).toEqual(titles);
  expect([android.entry('Общая A')!.password, android.entry('Общая B')!.password]).toEqual(['a-web', 'b-android']);
  expect([(await web.read('Общая A')).password, (await web.read('Общая B')).password]).toEqual(['a-web', 'b-android']);
});

test('обе загрузки идут одновременно: последняя затирает первую, следующий синк всё возвращает', async () => {
  await pair();
  // Первая загрузка ждёт вторую: оба клиента видели одну версию, и Drive принимает обе (условной записи нет).
  const waiting = new Set<string>();
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  drive.beforeUpload = (token) => {
    waiting.add(token);
    if (waiting.size === 2) open();
    return gate;
  };
  await web.addEntry({ title: 'Гонка: веб' });
  await addOnAndroid('Гонка: Android');
  await Promise.all([web.sync(), android.synced()]);
  expect(waiting).toEqual(new Set([web.token, android.token]));

  await web.sync();
  await android.synced();
  await web.sync();
  expect(await web.titles()).toEqual(['Гонка: Android', 'Гонка: веб']);
  expect(android.titles()).toEqual(['Гонка: Android', 'Гонка: веб']);
});

test.each(['web', 'android'] as const)('конфликт в одной записи: побеждает более поздняя правка (%s), оба клиента сходятся', async (later) => {
  await pair();
  await web.addEntry({ title: 'Спорная', login: 'start', password: 'start' });
  await web.sync();
  await android.synced();

  const onWeb = () => web.editEntry('Спорная', { login: 'web', password: 'web' });
  const onAndroid = () => editOnAndroid('Спорная', { username: 'android', password: 'android' });
  if (later === 'web') { await onAndroid(); await onWeb(); } else { await onWeb(); await onAndroid(); }
  // Порядок загрузки — обратный порядку правок: решает время правки, а не кто загрузил последним.
  if (later === 'web') { await web.sync(); await android.synced(); await web.sync(); }
  else { await android.synced(); await web.sync(); await android.synced(); }

  // Запись побеждает целиком: логин и пароль — от одной правки.
  expect(await web.read('Спорная')).toMatchObject({ login: later, password: later });
  expect(android.entry('Спорная')).toMatchObject({ username: later, password: later });
  expect(await web.titles()).toEqual(['Спорная']);
});

test('удаление доходит в обе стороны и не возвращается', async () => {
  await pair();
  for (const title of ['Останется', 'Удалит Android', 'Удалит веб']) await web.addEntry({ title });
  await web.sync();
  await android.synced();

  await android.deleteEntry('Удалит Android');
  await web.deleteEntry('Удалит веб');
  await web.sync();
  await android.synced();
  await web.sync();
  await android.synced();

  expect(await web.titles()).toEqual(['Останется']);
  expect(android.titles()).toEqual(['Останется']);
  await web.lock();
  await web.unlock(PASSWORD);
  expect(await web.titles()).toEqual(['Останется']);
});

test('мастер-пароль сменили на Android → веб просит новый, его неотправленная правка цела', async () => {
  await pair();
  await web.addEntry({ title: 'До смены' });
  await web.sync();
  await android.synced();
  const before = drive.envelope();

  expect(await android.store.getState().rotate({
    currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirm: NEW_PASSWORD, recovery: { mode: 'none' },
  })).toEqual({ ok: true });
  await android.synced();
  expect(drive.envelope()).toMatchObject({ vaultId: before.vaultId });
  expect(drive.envelope().kid).not.toBe(before.kid);
  expect(drive.vaultFile().revisions.length).toBe(1);   // прежние версии (старый пароль) удалены из Drive

  await web.addEntry({ title: 'Правка веба' });
  await web.pressSync();
  const dialog = await web.openPasswordPrompt();
  await web.submitNewPassword(dialog, PASSWORD);
  await dialog.getByText('Неверный мастер-пароль.').waitFor();
  await web.submitNewPassword(dialog, NEW_PASSWORD);
  await dialog.waitFor({ state: 'detached' });
  await web.idle();
  await android.synced();
  expect(await web.titles()).toEqual(['До смены', 'Правка веба']);
  expect(android.titles()).toEqual(['До смены', 'Правка веба']);

  await web.lock();
  await web.submitUnlock(PASSWORD);
  await web.page.getByText('Неверный мастер-пароль.').waitFor();
  await web.unlock(NEW_PASSWORD);
  expect(await web.titles()).toEqual(['До смены', 'Правка веба']);
});

test('мастер-пароль сменили на вебе → Android просит новый, его неотправленная правка цела', async () => {
  await pair();
  await web.addEntry({ title: 'До смены' });
  await web.sync();
  await android.synced();
  const { kid } = drive.envelope();

  await web.changeMasterPassword(PASSWORD, NEW_PASSWORD);
  await web.sync();
  expect(drive.envelope().kid).not.toBe(kid);

  await addOnAndroid('Правка Android');
  expect(await android.refresh()).toBe('needsPassword');
  expect(android.sync.useStatus.getState()).toMatchObject({ indicator: 'needsPassword', passwordPrompt: true });
  expect((await android.sync.submitPassword(PASSWORD))?.status).toBe('wrongPassword');
  expect((await android.sync.submitPassword(NEW_PASSWORD))?.status).toMatch(/^(uploaded|merged)$/);
  await web.sync();
  expect(await web.titles()).toEqual(['До смены', 'Правка Android']);
  expect(android.titles()).toEqual(['До смены', 'Правка Android']);

  android.store.getState().lock();
  expect(await android.store.getState().unlock(PASSWORD)).toEqual({ ok: false, error: 'wrongPassword' });
  expect(await android.store.getState().unlock(NEW_PASSWORD)).toEqual({ ok: true });
  expect(android.titles()).toEqual(['До смены', 'Правка Android']);
});

test('TOTP, коды восстановления (файл v3+) и папки целы в обе стороны', async () => {
  secrets.push(TOTP_WEB, 'GEZDGNBVGY3TQOJQ', '1234-5678', 'wxyz-0002');
  await pair();
  expect(drive.envelope().version).toBeLessThan(3);
  await web.addGroup('Личное');
  await web.sync();   // иначе отложенный синк группы может закончиться сразу после сохранения записи и сменить «ждёт отправки» на «синхронизировано»
  await web.addEntry({ title: 'С веба', totp: TOTP_WEB, codes: '1234-5678\n8765-4321', group: 'Личное' });
  await web.sync();
  expect(drive.envelope().version).toBeGreaterThanOrEqual(3);

  await android.synced();
  const fromWeb = android.entry('С веба')!;
  expect(fromWeb.backupCodes).toEqual([{ code: '1234-5678', used: false }, { code: '8765-4321', used: false }]);
  expect(android.folderOf('С веба')).toEqual(['Личное']);
  expect(await web.read('С веба').then((e) => totpCode(fromWeb.totp).includes(e.totpCode!))).toBe(true);

  // Android отмечает код использованным и заводит свою запись с кодами в подпапке.
  const store = android.store.getState();
  await store.updateEntry({ ...fromWeb, backupCodes: [{ code: '1234-5678', used: true }, { code: '8765-4321', used: false }] });
  const folder = await store.addFolder('Работа', fromWeb.folderId);
  if (!folder.ok) throw new Error('addFolder failed');
  await store.addEntry({ title: 'С Android', totp: TOTP_ANDROID, folderId: folder.value.id, backupCodes: [{ code: 'abcd-0001', used: true }, { code: 'wxyz-0002', used: false }] });
  await android.synced();

  await web.sync();
  expect(await web.read('С веба')).toMatchObject({ group: 'Личное', codes: [{ code: '1234-5678', used: true }, { code: '8765-4321', used: false }] });
  const fromAndroid = await web.read('С Android');
  expect(fromAndroid).toMatchObject({ group: 'Личное › Работа', codes: [{ code: 'abcd-0001', used: true }, { code: 'wxyz-0002', used: false }] });
  expect(totpCode(android.entry('С Android')!.totp)).toContain(fromAndroid.totpCode);

  // Правка другого поля на вебе не теряет ни TOTP, ни отметки, ни папку записи, созданной на Android.
  await web.editEntry('С Android', { login: 'edited-on-web' });
  await web.sync();
  await android.synced();
  expect(android.entry('С Android')).toMatchObject({
    username: 'edited-on-web', totp: TOTP_ANDROID, folderId: folder.value.id,
    backupCodes: [{ code: 'abcd-0001', used: true }, { code: 'wxyz-0002', used: false }],
  });
  expect(drive.envelope().version).toBeGreaterThanOrEqual(3);
});

test('избранное — своё на каждом клиенте: правки с другого его не сбивают, в хранилище оно не пишется', async () => {
  await pair();
  await web.addEntry({ title: 'Звезда веба' });
  await web.addEntry({ title: 'Звезда Android' });
  await web.sync();
  await android.synced();

  const before = android.store.getState().vault!.allEntries;
  await web.toggleFavorite('Звезда веба');
  await android.favorites.getState().toggle(android.entry('Звезда Android')!.id);
  await web.sync();
  await android.synced();
  expect(android.store.getState().vault!.allEntries).toEqual(before);   // хранилище отметками не тронуто

  await editOnAndroid('Звезда веба', { username: 'android' });
  await android.synced();
  await web.editEntry('Звезда Android', { login: 'web' });
  await web.sync();
  await android.synced();

  expect(await web.favorites()).toEqual(['Звезда веба']);
  expect(android.favorites.getState().ids).toEqual([android.entry('Звезда Android')!.id]);
  expect(android.entry('Звезда Android')!.username).toBe('web');
  expect((await web.read('Звезда веба')).login).toBe('android');
});
