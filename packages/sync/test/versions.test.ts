// «Прошлые версии»: список и открытие ревизий Drive, восстановление повреждённого файла (SYNC.md). Без сети.
import { GoogleDriveRemote, type TokenProvider } from '../src/GoogleDriveRemote';
import { restoreFromVersion } from '../../core/src/restore';
import { SyncEngine } from '../src/SyncEngine';
import { RemoteStorageError, type RemoteVersion } from '../src/syncTypes';
import { Device, FakeDrive, FakeRemoteStorage, MemoryLocalStore, PASSWORD, entry, sodiumReady, titlesIn, titlesOf } from './syncHelpers';

const NEW_PASSWORD = 'новый-пароль-2';
const CORRUPT = '{"format":"sanduq","version":2,"broken":true}';

async function versionsOf(engine: SyncEngine): Promise<RemoteVersion[]> {
  const list = await engine.listVersions();
  if (list.status !== 'ok' || list.versions === null) throw new Error('no list');
  return list.versions;
}

/** Два устройства с записью «Почта»; в Drive — ревизии rev-1 (пусто) и rev-2 («Почта»). */
async function setup() {
  const remote = new FakeRemoteStorage();
  const a = await Device.create(remote, PASSWORD);
  await a.sync();
  await a.edit((v) => v.add({ title: 'Почта', password: 'p1' }));
  await a.sync();
  const b = await Device.openFromDrive(remote, PASSWORD);
  return { remote, a, b };
}

describe('GoogleDriveRemote.downloadRevision', () => {
  const tokens: TokenProvider = { getAccessToken: async () => 'tok', refreshAccessToken: async () => 'tok2' };
  function drive() {
    const d = new FakeDrive();
    d.add('f/1', 'сейчас', 2, 1000);
    d.revisions.set('f/1', [{ id: 'r 1', modified: 1000, content: 'раньше' }, { id: 'r2', modified: 2000, content: 'сейчас' }]);
    return { d, remote: new GoogleDriveRemote(tokens, d.fetch) };
  }

  test('GET revisions/{id}?alt=media, id экранируются', async () => {
    const { d, remote } = drive();
    expect(await remote.downloadRevision('f/1', 'r 1')).toBe('раньше');
    expect(d.requests).toHaveLength(1);
    expect(d.requests[0]).toMatchObject({ method: 'GET', url: 'https://www.googleapis.com/drive/v3/files/f%2F1/revisions/r%201?alt=media' });
  });

  test('ревизии уже нет (404) — null; прочие ошибки — исключением', async () => {
    const { d, remote } = drive();
    expect(await remote.downloadRevision('f/1', 'нет')).toBeNull();
    d.failNext.push({ status: 500 });
    await expect(remote.downloadRevision('f/1', 'r2')).rejects.toMatchObject({ kind: 'transient' });
    d.failNext.push({ status: 403 });
    await expect(remote.downloadRevision('f/1', 'r2')).rejects.toMatchObject({ kind: 'forbidden' });
  });
});

describe('список версий', () => {
  test('новые первыми, текущая отмечена; ничего не скачивается и не пишется', async () => {
    const { remote, a } = await setup();
    const uploads = remote.uploadCalls, downloads = remote.downloadCalls;
    expect(await versionsOf(a.engine)).toEqual([
      { id: 'rev-2', modifiedTime: 2000, fileId: remote.fileId, current: true },
      { id: 'rev-1', modifiedTime: 1000, fileId: remote.fileId, current: false },
    ]);
    expect([remote.uploadCalls, remote.downloadCalls]).toEqual([uploads, downloads]);
  });

  test('файла нет — versions: null; ошибки связи и входа — статусом', async () => {
    const { remote, a } = await setup();
    remote.failNext.set('listRevisions', new TypeError('Network request failed'));
    expect(await a.engine.listVersions()).toEqual({ status: 'offline' });
    remote.failNext.set('info', new RemoteStorageError('unauthorized', 'x'));
    expect(await a.engine.listVersions()).toEqual({ status: 'authRequired' });
    remote.failNext.set('info', new RemoteStorageError('forbidden', 'x'));
    expect(await a.engine.listVersions()).toEqual({ status: 'accessRevoked' });
    remote.json = null;
    expect(await a.engine.listVersions()).toEqual({ status: 'ok', versions: null });
  });
});

describe('открытие версии', () => {
  test('без пароля своим ключом; открытое хранилище, локальный файл и Drive не меняются', async () => {
    const { remote, a } = await setup();
    await a.edit((v) => v.delete(v.entriesList[0]!.id));
    const before = { file: a.local.vault, state: a.local.state, remote: remote.json };
    const r = await a.engine.openVersion(a.vault, (await versionsOf(a.engine))[0]!);
    if (r.status !== 'opened') throw new Error(r.status);
    expect(titlesOf(r.vault)).toEqual(['Почта']);
    expect(r.otherVault).toBe(false);
    expect(a.titles).toEqual([]);
    expect({ file: a.local.vault, state: a.local.state, remote: remote.json }).toEqual(before);
  });

  test('после ротации — прежним ключом из keyring, без старого пароля', async () => {
    const { a } = await setup();
    a.vault.rotate(NEW_PASSWORD, null);
    await a.engine.saveRotated(a.vault, false);
    await a.sync();
    const [, old] = await versionsOf(a.engine);
    expect((await a.engine.openVersion(a.vault, old!)).status).toBe('opened');
  });

  test('ключа нет: пароль той версии; неверный — wrongPassword; версия качается один раз', async () => {
    const { remote, a, b } = await setup();
    b.vault.rotate(NEW_PASSWORD, null);           // b сменил пароль, a об этом ещё не знает
    await b.engine.saveRotated(b.vault, false);
    await b.sync();
    const [latest] = await versionsOf(a.engine);
    let downloads = 0;
    const real = remote.downloadRevision.bind(remote);
    remote.downloadRevision = (...args) => { downloads++; return real(...args); };
    expect(await a.engine.openVersion(a.vault, latest!)).toEqual({ status: 'needsPassword' });
    expect(await a.engine.openVersion(a.vault, latest!, PASSWORD)).toEqual({ status: 'wrongPassword' });
    expect((await a.engine.openVersion(a.vault, latest!, NEW_PASSWORD)).status).toBe('opened');
    expect(downloads).toBe(1);
  });

  test('версия другого хранилища помечена; повреждённая, новее формата и уже удалённая — свои статусы', async () => {
    const { remote, a } = await setup();
    const other = await Device.create(new FakeRemoteStorage(), 'другой-пароль-3');
    remote.writeExternally(other.vault.save());
    remote.writeExternally(CORRUPT);
    remote.writeExternally('{"format":"sanduq","version":99}');
    const [newer, corrupt, foreign] = await versionsOf(a.engine);
    expect(await a.engine.openVersion(a.vault, foreign!)).toEqual({ status: 'needsPassword' });
    expect(await a.engine.openVersion(a.vault, foreign!, 'другой-пароль-3')).toMatchObject({ status: 'opened', otherVault: true });
    expect(await a.engine.openVersion(a.vault, corrupt!)).toEqual({ status: 'corrupted' });
    expect(await a.engine.openVersion(a.vault, newer!)).toEqual({ status: 'updateRequired' });
    expect(await a.engine.openVersion(a.vault, { ...foreign!, id: 'нет' })).toEqual({ status: 'gone' });
    remote.failNext.set('downloadRevision', new TypeError('Network request failed'));
    expect(await a.engine.openVersion(a.vault, foreign!)).toEqual({ status: 'offline' });
  });

  test('возврат удалённой записи — обычная правка: доходит до другого устройства, неотправленная правка цела', async () => {
    const { a, b } = await setup();
    await b.edit((v) => v.delete(v.entriesList[0]!.id));
    await b.sync();
    await a.sync();
    expect(a.titles).toEqual([]);
    await a.edit((v) => v.add(entry('Неотправленная')));
    const old = (await versionsOf(a.engine)).find((v) => v.id === 'rev-2')!;
    const r = await a.engine.openVersion(a.vault, old);
    if (r.status !== 'opened') throw new Error(r.status);
    await a.edit((v) => { restoreFromVersion(v, r.vault, r.vault.entriesList.map((e) => e.id)); });
    expect((await a.sync()).status).toBe('uploaded');
    await b.sync();
    expect(b.titles).toEqual(['Неотправленная', 'Почта']);
    expect(b.vault.entriesList.find((e) => e.title === 'Почта')!.password).toBe('p1');
  });
});

describe('повреждённый файл в Drive: repairRemote', () => {
  test('сливает последнюю читаемую версию (правки другого устройства) и локальные правки, затем заменяет файл', async () => {
    const { remote, a, b } = await setup();
    await b.edit((v) => v.add(entry('С другого устройства')));
    await b.sync();
    remote.writeExternally(CORRUPT);
    await a.edit((v) => v.add(entry('Неотправленная')));
    expect((await a.sync()).status).toBe('remoteCorrupted');
    expect(remote.json).toBe(CORRUPT);

    expect((await a.engine.repairRemote(a.vault)).status).toBe('merged');
    expect(await titlesIn(remote.json!, PASSWORD)).toBe('Неотправленная,Почта,С другого устройства');
    expect(await a.localTitles(PASSWORD)).toEqual(a.titles);
    expect((await a.sync()).status).toBe('upToDate');
    expect((await b.sync()).status).toBe('merged');
  });

  test('читаемых версий нет — записывает локальные данные', async () => {
    const { remote, a } = await setup();
    remote.writeExternally(CORRUPT);
    remote.revisions = remote.revisions.slice(-1);
    expect((await a.engine.repairRemote(a.vault)).status).toBe('uploaded');
    expect(await titlesIn(remote.json!, PASSWORD)).toBe('Почта');
  });

  test('файл уже читается — ничего не записано', async () => {
    const { remote, a } = await setup();
    const uploads = remote.uploadCalls;
    expect((await a.engine.repairRemote(a.vault)).status).toBe('remoteChanged');
    expect(remote.uploadCalls).toBe(uploads);
  });

  test('файл изменился, пока искали версию, — remoteChanged, чужая запись цела', async () => {
    const { remote, a, b } = await setup();
    remote.writeExternally(CORRUPT);
    const good = b.vault.save();
    remote.before.set('downloadRevision', async () => { remote.writeExternally(good); });
    expect((await a.engine.repairRemote(a.vault)).status).toBe('remoteChanged');
    expect(remote.json).toBe(good);
  });

  test('последняя версия закрыта новым паролем — needsPassword, смена пароля не откатывается; после пароля чинится', async () => {
    const { remote, a, b } = await setup();
    b.vault.rotate(NEW_PASSWORD, null);
    await b.engine.saveRotated(b.vault, false);
    await b.sync();
    remote.writeExternally(CORRUPT);
    const r = await a.engine.repairRemote(a.vault);
    expect(r).toMatchObject({ status: 'needsPassword', sameVault: true });
    expect(remote.json).toBe(CORRUPT);
    expect((await a.engine.mergeWithPassword(a.vault, r.remoteJson!, NEW_PASSWORD)).status).toBe('remoteCorrupted');
    expect((await a.engine.repairRemote(a.vault)).status).toBe('merged');
    expect(await titlesIn(remote.json!, NEW_PASSWORD)).toBe('Почта');
  });

  test('файл или версия новее формата — updateRequired; ревизии недоступны — offline; Drive не тронут', async () => {
    const { remote, a } = await setup();
    const newer = '{"format":"sanduq","version":99}';
    remote.writeExternally(newer);
    expect((await a.engine.repairRemote(a.vault)).status).toBe('updateRequired');
    remote.writeExternally(CORRUPT);
    expect((await a.engine.repairRemote(a.vault)).status).toBe('updateRequired');
    remote.failNext.set('listRevisions', new TypeError('Network request failed'));
    expect((await a.engine.repairRemote(a.vault)).status).toBe('offline');
    expect(remote.json).toBe(CORRUPT);
  });

  test('версии другого хранилища пропускаются', async () => {
    const { remote, a } = await setup();
    remote.writeExternally((await Device.create(new FakeRemoteStorage(), 'другой-пароль-3')).vault.save());
    remote.writeExternally(CORRUPT);
    expect((await a.engine.repairRemote(a.vault)).status).toBe('merged');
    expect(await titlesIn(remote.json!, PASSWORD)).toBe('Почта');
  });

  test('правка и синк во время записи не теряются: синк выполняется следом', async () => {
    const { remote, a } = await setup();
    remote.writeExternally(CORRUPT);
    let queued: Promise<{ status: string }> | null = null;
    remote.before.set('upload', async () => {
      await a.edit((v) => v.add(entry('Во время записи')));
      queued = a.sync();
    });
    expect((await a.engine.repairRemote(a.vault)).status).toBe('merged');
    expect((await queued!).status).toBe('uploaded');
    expect(await titlesIn(remote.json!, PASSWORD)).toBe('Во время записи,Почта');
  });
});

describe('локальной копии нет, файл в Drive повреждён: adoptVersion', () => {
  async function fresh(remote: FakeRemoteStorage) {
    const sodium = await sodiumReady();
    const local = new MemoryLocalStore();
    return { local, engine: new SyncEngine({ remote, local, sodium: async () => sodium }) };
  }

  test('версия открывается паролем, становится неотправленной копией; Drive заменяется только явно', async () => {
    const { remote } = await setup();
    remote.writeExternally(CORRUPT);
    const { local, engine } = await fresh(remote);
    expect(await engine.downloadRemote()).toBe(CORRUPT);
    const old = (await versionsOf(engine))[1]!;
    expect(await engine.openVersion(null, old)).toEqual({ status: 'needsPassword' });
    const r = await engine.openVersion(null, old, PASSWORD);
    if (r.status !== 'opened') throw new Error(r.status);
    await engine.adoptVersion(r.vault, old);
    expect(local.state).toMatchObject({ remoteFileId: remote.fileId, lastSyncedVersion: null, dirty: true });
    expect(await titlesIn(local.vault!, PASSWORD)).toBe('Почта');

    r.vault.add(entry('Новая'));
    await engine.saveLocal(r.vault);
    expect((await engine.sync(r.vault)).status).toBe('remoteCorrupted');   // правка не перезаписывает файл молча
    expect(remote.json).toBe(CORRUPT);
    expect((await engine.repairRemote(r.vault)).status).toBe('merged');
    expect(await titlesIn(remote.json!, PASSWORD)).toBe('Новая,Почта');
  });

  test('существующий локальный файл не перезаписывается', async () => {
    const { a } = await setup();
    const file = a.local.vault;
    await expect(a.engine.adoptVersion(a.vault, (await versionsOf(a.engine))[0]!)).rejects.toThrow();
    expect(a.local.vault).toBe(file);
  });
});
