// Порт GoogleDriveRemoteTests.cs: Drive на фейковом fetch (FakeDrive), без сети.
import { Vault } from '../../core/src/sanduq';
import { DRIVE_FILE_SCOPE, FOLDER_MIME, GoogleDriveRemote, type TokenProvider } from '../src/GoogleDriveRemote';
import { SyncEngine } from '../src/SyncEngine';
import { RemoteStorageError, type RemoteErrorKind } from '../src/syncTypes';
import { FAST_KDF, FakeDrive, MemoryLocalStore, entry, sodiumReady, titlesOf } from './syncHelpers';

const T0 = Date.UTC(2026, 0, 1);
const MIN = 60_000;

class FakeTokens implements TokenProvider {
  access = 'tok-1';
  refreshed: string[] = [];
  refreshError: RemoteStorageError | null = null;
  async getAccessToken() { return this.access; }
  async refreshAccessToken(stale: string) {
    this.refreshed.push(stale);
    if (this.refreshError) throw this.refreshError;
    this.access = `tok-${this.refreshed.length + 1}`;
    return this.access;
  }
}

function setup() {
  const drive = new FakeDrive();
  const tokens = new FakeTokens();
  const remote = new GoogleDriveRemote(tokens, drive.fetch);
  return { drive, tokens, remote };
}

describe('GoogleDriveRemote: чтение', () => {
  test('пустой Drive — null и нет дубликатов', async () => {
    const { remote } = setup();
    expect(await remote.getInfo()).toBeNull();
    expect(await remote.listDuplicates()).toEqual([]);
  });

  test('info: id, version (строка int64 → число), modifiedTime', async () => {
    const { drive, remote } = setup();
    drive.add('abc', '{}', 42, T0);
    expect(await remote.getInfo()).toEqual({ fileId: 'abc', version: 42, modifiedTime: T0 });
  });

  test('файлы без свойства sanduqVault и из корзины игнорируются', async () => {
    const { drive, remote } = setup();
    drive.add('trashed', '{}', 1, T0).trashed = true;
    drive.add('other', '{}', 1, T0).props = {};
    expect(await remote.getInfo()).toBeNull();
  });

  test('переименованный и перемещённый файл находится по свойству (ADR 0009)', async () => {
    const { drive, remote } = setup();
    const f = drive.add('moved', '{}', 3, T0);
    f.name = 'мои пароли.txt';
    f.parent = 'somewhere-else';
    expect(await remote.getInfo()).toMatchObject({ fileId: 'moved', version: 3 });
  });

  test('поиск — по appProperties в spaces=drive, не appDataFolder', async () => {
    const { drive, remote } = setup();
    await remote.getInfo();
    const q = new URL(drive.requests[0].url).searchParams;
    expect(q.get('spaces')).toBe('drive');
    expect(q.get('q')).toBe("appProperties has { key='sanduqVault' and value='1' } and trashed = false");
    expect(drive.requests[0].url).not.toContain('appDataFolder');
  });

  test('пагинация; основной — самый старый по createdTime', async () => {
    const { drive, remote } = setup();
    drive.serverPageSize = 2;
    drive.add('c', '{}', 1, T0 + 3 * MIN);
    drive.add('b', '{}', 1, T0 + 2 * MIN);
    drive.add('e', '{}', 1, T0 + 5 * MIN);
    drive.add('a', '{}', 7, T0 + MIN);   // на последней странице
    drive.add('d', '{}', 1, T0 + 4 * MIN);

    const info = await remote.getInfo();
    expect(info).toMatchObject({ fileId: 'a', version: 7 });
    expect((await remote.listDuplicates()).map((d) => d.fileId)).toEqual(['b', 'c', 'd', 'e']);
    expect(drive.requests.filter((r) => r.method === 'GET' && r.url.includes('/drive/v3/files?')).length).toBe(6);
  });

  test('одинаковый createdTime — меньший id (ordinal)', async () => {
    const { drive, remote } = setup();
    drive.add('zz', '{}', 1, T0);
    drive.add('aa', '{}', 1, T0);
    expect((await remote.getInfo())!.fileId).toBe('aa');
  });

  test('download: содержимое основного файла и его метаданные', async () => {
    const { drive, remote } = setup();
    drive.add('new', '{"n":2}', 3, T0 + 24 * 60 * MIN);
    drive.add('old', '{"n":1}', 9, T0);
    const { json, info } = await remote.download();
    expect(json).toBe('{"n":1}');
    expect(info).toMatchObject({ fileId: 'old', version: 9 });
    expect(await remote.downloadDuplicate('new')).toBe('{"n":2}');
  });

  test('download: метаданные читаются раньше содержимого', async () => {
    const { drive, remote } = setup();
    drive.add('a', '{}', 1, T0);
    await remote.download();
    const kinds = drive.requests.map((r) => (r.url.includes('alt=media') ? 'media' : 'list'));
    expect(kinds).toEqual(['list', 'media']);
  });
});

describe('GoogleDriveRemote: запись', () => {
  test('upload: создаёт папку Sanduq и файл (multipart), затем обновляет тот же файл', async () => {
    const { drive, remote } = setup();
    const created = await remote.upload('{"v":"один"}', null);
    expect(drive.vaults).toHaveLength(1);
    expect(drive.vaults[0].id).toBe(created.fileId);
    expect(drive.vaults[0].content).toBe('{"v":"один"}');

    const updated = await remote.upload('{"v":2}', created);
    expect(updated.fileId).toBe(created.fileId);
    expect(updated.version).toBe(created.version + 1);
    expect(drive.vaults).toHaveLength(1);
    expect(drive.vaults[0].content).toBe('{"v":2}');
    expect(await remote.getInfo()).toEqual(updated);
    const methods = drive.requests.filter((r) => r.url.includes('/upload/')).map((r) => r.method);
    expect(methods).toEqual(['POST', 'PATCH']);
  });

  test('upload: папка Sanduq создаётся один раз и переиспользуется', async () => {
    const { drive, remote } = setup();
    await remote.upload('{}', null);
    drive.files = drive.files.filter((f) => f.mimeType === FOLDER_MIME);   // файл удалили, папка осталась
    await remote.upload('{}', null);
    const folders = drive.files.filter((f) => f.mimeType === FOLDER_MIME);
    expect(folders).toHaveLength(1);
    expect(drive.requests.filter((r) => r.method === 'POST' && !r.url.includes('/upload/'))).toHaveLength(1);
    expect(drive.files.find((f) => f.props.sanduqVault === '1')!.parent).toBe(folders[0].id);
  });

  test('deleteDuplicate удаляет; отсутствующий (404) — не ошибка', async () => {
    const { drive, remote } = setup();
    drive.add('a', '{}', 1, T0);
    drive.add('b', '{}', 1, T0 + 1000);
    await remote.deleteDuplicate('b');
    await remote.deleteDuplicate('b');
    expect(drive.files.map((f) => f.id)).toEqual(['a']);
  });
});

describe('GoogleDriveRemote: ошибки → RemoteStorageError', () => {
  const mapping: Array<[number, string | null, RemoteErrorKind]> = [
    [401, 'authError', 'unauthorized'],
    [403, 'insufficientPermissions', 'forbidden'],
    [403, 'appNotAuthorizedToFile', 'forbidden'],
    [403, 'rateLimitExceeded', 'transient'],
    [403, 'userRateLimitExceeded', 'transient'],
    [429, 'rateLimitExceeded', 'transient'],
    [500, 'backendError', 'transient'],
    [502, null, 'transient'],
    [503, 'backendError', 'transient'],
    [404, 'notFound', 'transient'],
    [408, null, 'transient'],
  ];
  // 401 обновляет токен и повторяет запрос — «не вышло» = 401 дважды подряд
  const enqueue = (drive: FakeDrive, status: number, reason: string | null) => {
    drive.failNext.push({ status, reason });
    if (status === 401) drive.failNext.push({ status, reason });
  };

  test.each(mapping)('list: HTTP %i (%s) → %s', async (status, reason, kind) => {
    const { drive, remote } = setup();
    enqueue(drive, status, reason);
    await expect(remote.getInfo()).rejects.toMatchObject({ name: 'RemoteStorageError', kind });
  });

  test.each(mapping)('upload: HTTP %i (%s) → %s, файл не создан', async (status, reason, kind) => {
    const { drive, remote } = setup();
    enqueue(drive, status, reason);
    await expect(remote.upload('{}', null)).rejects.toMatchObject({ kind });
    expect(drive.files).toHaveLength(0);
  });

  test.each(mapping)('download: HTTP %i (%s) → %s', async (status, reason, kind) => {
    const { drive, remote } = setup();
    drive.add('a', '{}', 1, T0);
    enqueue(drive, status, reason);
    await expect(remote.downloadDuplicate('a')).rejects.toMatchObject({ kind });
  });

  test('update удалённого файла — transient, а следующий info = null (→ RemoteMissing)', async () => {
    const { drive, remote } = setup();
    const info = await remote.upload('{}', null);
    drive.files = [];
    await expect(remote.upload('{}', info)).rejects.toMatchObject({ kind: 'transient' });
    expect(await remote.getInfo()).toBeNull();
  });

  test('нет сети (TypeError от fetch) — transient, для чтения и записи', async () => {
    const { drive, remote } = setup();
    drive.throwNext = new TypeError('Network request failed');
    await expect(remote.getInfo()).rejects.toMatchObject({ kind: 'transient' });
    drive.throwNext = new TypeError('Network request failed');
    await expect(remote.upload('{}', null)).rejects.toMatchObject({ kind: 'transient' });
  });

  test('таймаут запроса — transient', async () => {
    const hang: typeof fetch = (_u, init) => new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    const remote = new GoogleDriveRemote(new FakeTokens(), hang, 20);
    await expect(remote.getInfo()).rejects.toMatchObject({ kind: 'transient' });
  });

  test('отмена вызывающим не маппится — AbortError', async () => {
    const { remote } = setup();
    const ctl = new AbortController();
    ctl.abort();
    await expect(remote.getInfo(ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(remote.upload('{}', null, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  test('отмена во время запроса — AbortError, а не transient', async () => {
    const ctl = new AbortController();
    const hang: typeof fetch = (_u, init) => new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      ctl.abort();
    });
    const remote = new GoogleDriveRemote(new FakeTokens(), hang);
    await expect(remote.getInfo(ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('GoogleDriveRemote: токены', () => {
  test('Bearer-токен в каждом запросе', async () => {
    const { drive, remote } = setup();
    await remote.getInfo();
    expect(drive.requests.every((r) => r.headers.Authorization === 'Bearer tok-1')).toBe(true);
  });

  test('401 → токен обновляется и запрос повторяется один раз', async () => {
    const { drive, tokens, remote } = setup();
    drive.add('a', '{}', 5, T0);
    drive.failNext.push({ status: 401 });
    expect(await remote.getInfo()).toMatchObject({ fileId: 'a' });
    expect(tokens.refreshed).toEqual(['tok-1']);
    expect(drive.requests.map((r) => r.headers.Authorization)).toEqual(['Bearer tok-1', 'Bearer tok-2']);
  });

  test('401 и после обновления → unauthorized (повтор только один)', async () => {
    const { drive, tokens, remote } = setup();
    drive.failNext.push({ status: 401 }, { status: 401 }, { status: 401 });
    await expect(remote.getInfo()).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(tokens.refreshed).toHaveLength(1);
    expect(drive.requests).toHaveLength(2);
  });

  test('обновить токен не удалось (отозван) → unauthorized', async () => {
    const { drive, tokens, remote } = setup();
    tokens.refreshError = new RemoteStorageError('unauthorized', 'invalid_grant');
    drive.failNext.push({ status: 401 });
    await expect(remote.getInfo()).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  test('сообщения ошибок не содержат токен и тело ответа', async () => {
    const { drive, remote } = setup();
    drive.failNext.push({ status: 500, reason: 'SECRET-BODY' });
    const e = await remote.getInfo().catch((x: unknown) => x as Error);
    expect(String((e as Error).message)).not.toMatch(/tok-1|SECRET-BODY/);
  });
});

describe('GoogleDriveRemote: только Google API и scope drive.file', () => {
  test('все запросы — на https://www.googleapis.com', async () => {
    const { drive, remote } = setup();
    drive.add('dup', '{}', 1, T0 + 1000);
    drive.add('main', '{}', 1, T0);
    await remote.getInfo();
    await remote.download();
    await remote.upload('{}', { fileId: 'main', version: 1, modifiedTime: 0 });
    await remote.deleteDuplicate('dup');
    expect(drive.requests.length).toBeGreaterThan(4);
    expect(drive.requests.every((r) => new URL(r.url).origin === 'https://www.googleapis.com')).toBe(true);
  });

  test('чужой хост отвергается до запроса', async () => {
    const { drive, remote } = setup();
    await expect((remote as unknown as { request(u: string, i: RequestInit): Promise<Response> })
      .request('https://example.com/x', { method: 'GET' })).rejects.toThrow('non-Google');
    expect(drive.requests).toHaveLength(0);
  });

  test('scope — только drive.file', () => {
    expect(DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
  });
});

describe('SyncEngine + GoogleDriveRemote', () => {
  const PWD = 'correct horse';
  async function engineOn(remote: GoogleDriveRemote) {
    const sodium = await sodiumReady();
    const local = new MemoryLocalStore();
    return { sodium, local, engine: new SyncEngine({ remote, local, sodium: async () => sodium }) };
  }

  test('два устройства: правка на любом видна на другом', async () => {
    const { drive, remote } = setup();
    const A = await engineOn(remote);
    const a = Vault.create(A.sodium, PWD, FAST_KDF);
    a.add(entry('mail'));
    await A.engine.saveLocal(a);
    expect((await A.engine.sync(a)).status).toBe('uploaded');

    const B = await engineOn(new GoogleDriveRemote(new FakeTokens(), drive.fetch));
    const b = (await B.engine.openRemote(PWD))!;
    b.add(entry('bank'));
    await B.engine.saveLocal(b);
    expect((await B.engine.sync(b)).status).toBe('uploaded');

    expect((await A.engine.sync(a)).status).toBe('merged');
    expect(titlesOf(a)).toEqual(['bank', 'mail']);
    expect(drive.vaults).toHaveLength(1);
  });

  test('лишний файл того же хранилища сливается в основной и удаляется', async () => {
    const { drive, remote } = setup();
    const sodium = await sodiumReady();
    const v = Vault.create(sodium, PWD, FAST_KDF);
    v.add(entry('first'));
    drive.add('old', v.save(), 5, T0);
    v.add(entry('second'));
    drive.add('dup', v.save(), 1, T0 + 1000);   // повтор создания после таймаута

    const { engine } = await engineOn(remote);
    const opened = (await engine.openRemote(PWD))!;
    expect(titlesOf(opened)).toEqual(['first']);

    expect((await engine.sync(opened)).status).toBe('uploaded');
    expect(titlesOf(opened)).toEqual(['first', 'second']);
    expect(drive.files.map((f) => f.id)).toEqual(['old']);
    const check = Vault.open(sodium, drive.files[0].content, PWD);
    expect(titlesOf(check)).toEqual(['first', 'second']);
  });

  test('лишний файл другого хранилища не трогается', async () => {
    const { drive, remote } = setup();
    const sodium = await sodiumReady();
    drive.add('old', Vault.create(sodium, PWD, FAST_KDF).save(), 1, T0);
    drive.add('foreign', Vault.create(sodium, 'other password', FAST_KDF).save(), 1, T0 + 1000);

    const { engine } = await engineOn(remote);
    const opened = (await engine.openRemote(PWD))!;
    const r = await engine.sync(opened);
    expect(['upToDate', 'uploaded', 'merged']).toContain(r.status);
    expect(drive.files.map((f) => f.id).sort()).toEqual(['foreign', 'old']);
  });

  test('503 → offline и dirty; 401 → authRequired; 403 → accessRevoked; затем успех', async () => {
    const { drive, remote } = setup();
    const { sodium, local, engine } = await engineOn(remote);
    const v = Vault.create(sodium, PWD, FAST_KDF);
    await engine.saveLocal(v);

    drive.failNext.push({ status: 503, reason: 'backendError' });
    expect((await engine.sync(v)).status).toBe('offline');
    expect(local.state.dirty).toBe(true);
    drive.failNext.push({ status: 401 }, { status: 401 });
    expect((await engine.sync(v)).status).toBe('authRequired');
    drive.failNext.push({ status: 403, reason: 'insufficientPermissions' });
    expect((await engine.sync(v)).status).toBe('accessRevoked');
    expect((await engine.sync(v)).status).toBe('uploaded');
  });
});

