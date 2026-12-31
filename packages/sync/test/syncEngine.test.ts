// Порт desktop/tests/Sanduq.Sync.Tests/SyncEngineTests.cs: обязательные тесты SYNC.md (T1–T9) + служебные сценарии.
import { FORMAT_VERSION, Vault, VaultFormatError, WrongPasswordError } from '../../core/src/sanduq';
import { SyncEngine } from '../src/SyncEngine';
import { EMPTY_SYNC_STATE, RemoteStorageError, SyncBackoff, isSuccess, type RemoteErrorKind, type SyncStatus } from '../src/syncTypes';
import {
  Device, FakeRemoteStorage, MemoryLocalStore, PASSWORD, entry, sodiumReady, titlesIn,
} from './syncHelpers';

/** Устройство A создало хранилище и загрузило его, B открыло его из Drive. */
async function twoDevices() {
  const drive = new FakeRemoteStorage();
  const a = await Device.create(drive, PASSWORD);
  await a.edit((v) => v.add(entry('Mail')));
  expect((await a.sync()).status).toBe('uploaded');
  const b = await Device.openFromDrive(drive, PASSWORD);
  return { drive, a, b };
}

const gate = () => { let open!: () => void; const promise = new Promise<void>((r) => { open = r; }); return { promise, open }; };

describe('SyncEngine — обязательные тесты SYNC.md', () => {
  test('T1: пустой Drive — создаётся файл', async () => {
    const drive = new FakeRemoteStorage();
    const a = await Device.create(drive, PASSWORD);
    await a.edit((v) => v.add(entry('Mail')));

    const r = await a.sync();

    expect(r.status).toBe('uploaded');
    expect(isSuccess(r)).toBe(true);
    expect(drive.uploadCalls).toBe(1);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail');
    expect(a.local.state).toEqual({
      remoteFileId: drive.fileId, lastSyncedVersion: drive.version, lastSyncedAt: expect.any(String), dirty: false,
    });
  });

  test('T2: ничего не менялось — UpToDate без лишних загрузок', async () => {
    const { drive, a, b } = await twoDevices();
    const before = [drive.uploadCalls, drive.downloadCalls, drive.version];

    expect((await a.sync()).status).toBe('upToDate');
    expect((await b.sync()).status).toBe('upToDate');
    expect((await a.sync()).status).toBe('upToDate');

    expect([drive.uploadCalls, drive.downloadCalls, drive.version]).toEqual(before);
    expect(a.local.state.dirty).toBe(false);
  });

  test('T3: локальная правка — upload', async () => {
    const { drive, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    expect(b.local.state.dirty).toBe(true);
    const downloads = drive.downloadCalls;

    expect((await b.sync()).status).toBe('uploaded');

    expect(drive.downloadCalls).toBe(downloads);   // скачивать было незачем
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Wi-Fi');
    expect(b.local.state.dirty).toBe(false);
    expect(b.local.state.lastSyncedVersion).toBe(drive.version);
  });

  test('T4: удалённая правка — слияние без потери локальной', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    await b.sync();
    await a.edit((v) => v.add(entry('Server')));   // локальная правка, ещё не загружена

    expect((await a.sync()).status).toBe('merged');

    expect(a.titles).toEqual(['Mail', 'Server', 'Wi-Fi']);
    expect(await a.localTitles(PASSWORD)).toEqual(['Mail', 'Server', 'Wi-Fi']);   // слияние сразу записано локально
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Server,Wi-Fi');
    expect(a.local.state).toMatchObject({ remoteFileId: drive.fileId, lastSyncedVersion: drive.version, dirty: false });

    expect((await b.sync()).status).toBe('merged');
    expect(b.titles).toEqual(['Mail', 'Server', 'Wi-Fi']);
  });

  test('T5: гонка — оба загрузили; после следующего синка у обоих все изменения', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.add(entry('From A')));
    await b.edit((v) => v.add(entry('From B')));

    // A и B прочитали одну версию; B успел загрузить, пока A загружал своё — в Drive осталось A.
    drive.before.set('upload', async () => { expect((await b.sync()).status).toBe('uploaded'); });
    expect((await a.sync()).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('From A,Mail');   // правка B в Drive перезаписана…
    expect(await b.localTitles(PASSWORD)).toEqual(['From B', 'Mail']);   // …но цела локально у B

    expect((await b.sync()).status).toBe('merged');
    expect((await a.sync()).status).toBe('merged');

    const all = ['From A', 'From B', 'Mail'];
    expect(a.titles).toEqual(all);
    expect(b.titles).toEqual(all);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe(all.join(','));
    expect((await a.sync()).status).toBe('upToDate');
  });

  test('T6: пароль сменён на другом устройстве — NeedsPassword, после ввода успех', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => { v.add(entry('Wi-Fi')); v.rotate('пароль-2', null); });
    await b.sync();
    await a.edit((v) => v.add(entry('Server')));
    const [driveJson, uploads] = [drive.json, drive.uploadCalls];

    const r = await a.sync();

    expect(r.status).toBe('needsPassword');
    expect(r.remoteJson).toBe(driveJson);
    expect([drive.json, drive.uploadCalls]).toEqual([driveJson, uploads]);   // Drive не тронут
    expect(a.titles).toEqual(['Mail', 'Server']);                            // локально ничего не изменилось
    expect(a.local.state.dirty).toBe(true);

    expect((await a.engine.mergeWithPassword(a.vault, r.remoteJson!, 'не тот')).status).toBe('wrongPassword');
    expect(a.titles).toEqual(['Mail', 'Server']);

    const done = await a.engine.mergeWithPassword(a.vault, r.remoteJson!, 'пароль-2');

    expect(done.status).toBe('merged');
    expect(a.titles).toEqual(['Mail', 'Server', 'Wi-Fi']);
    expect(await a.localTitles('пароль-2')).toEqual(['Mail', 'Server', 'Wi-Fi']);
    expect(await titlesIn(drive.json!, 'пароль-2')).toBe('Mail,Server,Wi-Fi');
    await expect(titlesIn(drive.json!, PASSWORD)).rejects.toBeInstanceOf(WrongPasswordError);
    expect(a.local.state.dirty).toBe(false);
  });

  const transientErrors: Array<[string, () => unknown]> = [
    ['RemoteStorageError(transient)', () => new RemoteStorageError('transient', '503')],
    ['TypeError (fetch: нет сети)', () => new TypeError('Network request failed')],
    ['TimeoutError', () => Object.assign(new Error('timeout'), { name: 'TimeoutError' })],
    ['AbortError без отмены вызывающим (таймаут запроса)', () => Object.assign(new Error('timeout'), { name: 'AbortError' })],
  ];

  test.each(transientErrors)('T7: ошибка сети (%s) — dirty сохранён, следующий синк догоняет', async (_n, makeError) => {
    for (const op of ['info', 'download', 'upload']) {
      const { drive, a, b } = await twoDevices();
      await b.edit((v) => v.add(entry('Wi-Fi')));
      await b.sync();
      await a.edit((v) => v.add(entry('Server')));
      const error = makeError();
      drive.failNext.set(op, error);

      const r = await a.sync();

      expect(r.status).toBe('offline');
      expect(r.error).toBe(error);
      expect(r.retryAfterMs).toBe(SyncBackoff.initialMs);
      expect(a.local.state.dirty).toBe(true);
      expect(await a.localTitles(PASSWORD)).toContain('Server');
      expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Wi-Fi');

      expect((await a.sync()).status).toBe('merged');
      expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Server,Wi-Fi');
      expect(a.local.state.dirty).toBe(false);
    }
  });

  test('Offline: RetryAfter растёт 5→300 с и сбрасывается после успеха', async () => {
    const { drive, a } = await twoDevices();
    const delays: Array<number | undefined> = [];
    for (let i = 0; i < 8; i++) {
      drive.failNext.set('info', new TypeError('x'));
      delays.push((await a.sync()).retryAfterMs);
    }
    expect(delays).toEqual([5, 10, 20, 40, 80, 160, 300, 300].map((s) => s * 1000));

    expect((await a.sync()).status).toBe('upToDate');
    drive.failNext.set('info', new TypeError('x'));
    expect((await a.sync()).retryAfterMs).toBe(SyncBackoff.initialMs);
  });

  test.each<[RemoteErrorKind, SyncStatus]>([['unauthorized', 'authRequired'], ['forbidden', 'accessRevoked']])(
    'ошибки авторизации (%s) → %s: dirty остаётся, таймера повтора нет', async (kind, expected) => {
      const { drive, a } = await twoDevices();
      await a.edit((v) => v.add(entry('Server')));
      drive.failNext.set('upload', new RemoteStorageError(kind, 'http error'));

      const r = await a.sync();

      expect(r.status).toBe(expected);
      expect(r.retryAfterMs).toBeUndefined();
      expect(a.local.state.dirty).toBe(true);
      expect((await a.sync()).status).toBe('uploaded');
    });

  const badFiles: Array<[string, SyncStatus]> = [
    ['garbage', 'remoteCorrupted'], ['tampered-data', 'remoteCorrupted'], ['newer-version', 'updateRequired'],
  ];

  test.each(badFiles)('T8: повреждённый/новый удалённый файл (%s) — Drive не перезаписан', async (kind, expected) => {
    const { drive, a } = await twoDevices();
    const node = JSON.parse(drive.json!);
    if (kind === 'tampered-data') {
      const ct = Buffer.from(node.data.ct, 'base64');
      ct[0] ^= 1;
      node.data.ct = ct.toString('base64');
    }
    if (kind === 'newer-version') node.version = FORMAT_VERSION + 1;
    const bad = kind === 'garbage' ? '{not a vault' : JSON.stringify(node);
    drive.writeExternally(bad);
    await a.edit((v) => v.add(entry('Server')));
    const [uploads, version] = [drive.uploadCalls, drive.version];

    for (let i = 0; i < 2; i++) {   // и повторный синк не перезаписывает
      const r = await a.sync();
      expect(r.status).toBe(expected);
      expect(r.error).toBeInstanceOf(VaultFormatError);
      expect(isSuccess(r)).toBe(false);
    }

    expect([drive.json, drive.uploadCalls, drive.version]).toEqual([bad, uploads, version]);
    expect(a.titles).toEqual(['Mail', 'Server']);
    expect(await a.localTitles(PASSWORD)).toEqual(['Mail', 'Server']);
    expect(a.local.state.dirty).toBe(true);
  });

  test('T9: другой vault key — ошибка, локальные данные целы', async () => {
    const { drive, a } = await twoDevices();
    // Другое хранилище — даже с тем же паролем у него другой vault key.
    const other = await Device.create(drive, PASSWORD);
    await other.edit((v) => v.add(entry('Other')));
    const [localFile, driveJson, uploads] = [other.local.vault, drive.json, drive.uploadCalls];

    const r = await other.sync();
    expect(r.status).toBe('needsPassword');   // без пароля чужое не отличить от смены пароля

    const done = await other.engine.mergeWithPassword(other.vault, r.remoteJson!, PASSWORD);

    expect(done.status).toBe('differentVault');
    expect(done.error).toBeInstanceOf(Error);
    expect(other.titles).toEqual(['Other']);
    expect(other.local.vault).toBe(localFile);
    expect([drive.json, drive.uploadCalls]).toEqual([driveJson, uploads]);
    expect(a.titles).toEqual(['Mail']);
  });
});

describe('SyncEngine — служебные сценарии', () => {
  test('mergeWithPassword: нечитаемый удалённый файл — статус, ничего не изменено', async () => {
    const { drive, a } = await twoDevices();
    const newer = { ...JSON.parse(drive.json!), version: FORMAT_VERSION + 1 };
    const before = a.local.vault;

    expect((await a.engine.mergeWithPassword(a.vault, JSON.stringify(newer), PASSWORD)).status).toBe('updateRequired');
    expect((await a.engine.mergeWithPassword(a.vault, '{nope', PASSWORD)).status).toBe('remoteCorrupted');
    expect(a.local.vault).toBe(before);
    expect(a.titles).toEqual(['Mail']);
  });

  test('мьютекс: запросы во время прогона схлопываются в ОДИН дополнительный прогон', async () => {
    const { drive, a } = await twoDevices();
    const entered = gate();
    const release = gate();
    drive.before.set('info', async () => { entered.open(); await release.promise; });
    const infoCalls = drive.getInfoCalls;

    const first = a.sync();
    await entered.promise;
    await a.edit((v) => v.add(entry('Server')));   // правка во время прогона
    const second = a.sync();
    const third = a.sync();
    release.open();

    expect((await first).status).toBe('uploaded');    // первый прогон загрузил и правку
    expect((await second).status).toBe('upToDate');
    expect(third).toBe(second);                        // повторные запросы схлопнуты (один и тот же promise)
    expect(drive.getInfoCalls).toBe(infoCalls + 2);   // ровно два прогона
    expect(drive.maxConcurrent).toBe(1);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Server');
  });

  test('правка во время upload: dirty остаётся, следующий прогон её загружает', async () => {
    const { drive, a } = await twoDevices();
    await a.edit((v) => v.add(entry('One')));
    let followUp: ReturnType<Device['sync']> | null = null;
    const followUpGate = gate();
    drive.before.set('upload', async () => {
      // Снимок «One» уже сделан; сохранение «Two» и запрос синка приходят, пока идёт загрузка.
      await a.edit((v) => v.add(entry('Two')));
      followUp = a.sync();
      drive.before.set('info', () => followUpGate.promise);   // придержать второй прогон до проверок
    });

    expect((await a.sync()).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,One');
    expect(a.local.state.dirty).toBe(true);   // «Two» ещё не в Drive
    followUpGate.open();

    expect((await followUp!).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,One,Two');
    expect(a.local.state.dirty).toBe(false);
  });

  test('отмена: исключение AbortError, dirty остаётся, движок пригоден дальше', async () => {
    const { drive, a } = await twoDevices();
    await a.edit((v) => v.add(entry('Server')));
    const ctl = new AbortController();
    drive.before.set('upload', async () => { ctl.abort(); });

    await expect(a.engine.sync(a.vault, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(a.local.state.dirty).toBe(true);

    expect((await a.sync()).status).toBe('uploaded');
  });

  test('файл пропал из Drive: RemoteMissing; загрузка заново — только после подтверждения', async () => {
    const { drive, a, b } = await twoDevices();
    drive.json = null;   // удалили в Drive

    expect((await a.sync()).status).toBe('remoteMissing');
    expect(drive.json).toBeNull();

    expect((await a.engine.recreateRemote(a.vault)).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail');
    expect(a.local.state.remoteFileId).toBe(drive.fileId);
    expect((await b.sync()).status).toBe('merged');   // новый fileId — это изменение, а не «то же»
  });

  test('тот же номер version, но другой fileId — удалённое изменение', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    drive.writeExternally(b.vault.save());
    drive.fileId = 'recreated';
    drive.version = a.local.state.lastSyncedVersion!;

    expect((await a.sync()).status).toBe('merged');
    expect(a.titles).toEqual(['Mail', 'Wi-Fi']);
  });

  test('пароль сменён здесь, в Drive старый заголовок: слияние и загрузка с новым паролем', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.rotate('пароль-2', null));
    await b.edit((v) => v.add(entry('Wi-Fi')));
    await b.sync();

    expect((await a.sync()).status).toBe('merged');
    expect(await titlesIn(drive.json!, 'пароль-2')).toBe('Mail,Wi-Fi');
    expect((await b.sync()).status).toBe('needsPassword');
  });

  test('openRemote: пустой Drive — null; неверный пароль — исключение, локально ничего', async () => {
    const drive = new FakeRemoteStorage();
    const local = new MemoryLocalStore();
    const sodium = await sodiumReady();
    const engine = new SyncEngine({ remote: drive, local, sodium: async () => sodium });
    expect(await engine.openRemote(PASSWORD)).toBeNull();

    const a = await Device.create(drive, PASSWORD);
    await a.sync();
    await expect(engine.openRemote('не тот')).rejects.toBeInstanceOf(WrongPasswordError);
    expect(local.vault).toBeNull();
    expect(local.state).toEqual(EMPTY_SYNC_STATE);
  });

  test('openRemote/mergeWithPassword с внешним открывателем: пароль и KDF не в движке, итог и ошибки те же', async () => {
    const drive = new FakeRemoteStorage();
    const a = await Device.create(drive, PASSWORD);
    await a.sync();
    const sodium = await sodiumReady();
    const open = jest.fn((json: string, pw: string) => Promise.resolve(Vault.open(sodium, json, pw)));
    const engine = new SyncEngine({ remote: drive, local: new MemoryLocalStore(), sodium: async () => sodium });
    expect(await engine.openRemote(PASSWORD, undefined, open)).not.toBeNull();
    expect(open).toHaveBeenCalledTimes(1);

    const r = await a.engine.mergeWithPassword(a.vault, drive.json!, PASSWORD, undefined, open);
    expect(['uploaded', 'upToDate', 'merged']).toContain(r.status);
    expect(open).toHaveBeenCalledTimes(2);

    const wrong = () => Promise.reject(new WrongPasswordError());
    expect((await a.engine.mergeWithPassword(a.vault, drive.json!, 'x', undefined, wrong)).status).toBe('wrongPassword');
    const bad = () => Promise.reject(new VaultFormatError('x'));
    expect((await a.engine.mergeWithPassword(a.vault, drive.json!, 'x', undefined, bad)).status).toBe('remoteCorrupted');
    const boom = new Error('worker died');
    await expect(a.engine.mergeWithPassword(a.vault, drive.json!, 'x', undefined, () => Promise.reject(boom))).rejects.toBe(boom);
  });

  test('sync-state пишется при каждом изменении; перезапуск движка продолжает с него', async () => {
    const { drive, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));

    // «Перезапуск» устройства B: новый движок читает состояние из локального хранилища.
    const sodium = await sodiumReady();
    const restarted = new SyncEngine({ remote: drive, local: b.local, sodium: async () => sodium });
    const vault = Vault.open(sodium, b.local.vault!, PASSWORD);
    expect((await restarted.getState()).dirty).toBe(true);
    expect((await restarted.sync(vault)).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Wi-Fi');
  });

  test('SyncBackoff: 5 с → 5 мин, экспоненциально', () => {
    expect(SyncBackoff.delayMs(1)).toBe(5_000);
    expect(SyncBackoff.delayMs(2)).toBe(10_000);
    expect(SyncBackoff.delayMs(6)).toBe(160_000);
    expect(SyncBackoff.delayMs(7)).toBe(300_000);
    expect(SyncBackoff.delayMs(Number.MAX_SAFE_INTEGER)).toBe(300_000);
    expect(() => SyncBackoff.delayMs(0)).toThrow(RangeError);
  });
});

describe('SyncEngine — overwriteRemote', () => {
  test('локальная копия записана поверх файла без слияния', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    await b.sync();
    await a.edit((v) => v.add(entry('Bank')));

    expect((await a.engine.overwriteRemote(a.vault)).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Bank,Mail');   // «Wi-Fi» не вернулся
    expect(a.local.state.dirty).toBe(false);
    expect(a.local.state.lastSyncedVersion).toBe(drive.version);
    expect((await a.sync()).status).toBe('upToDate');
  });

  test('файл изменился между чтением и записью: remoteChanged, Drive не затёрт', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    drive.before.set('info', async () => {
      drive.before.set('info', async () => drive.writeExternally(b.vault.save()));
    });
    const uploads = drive.uploadCalls;

    expect((await a.engine.overwriteRemote(a.vault)).status).toBe('remoteChanged');
    expect(drive.uploadCalls).toBe(uploads);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Wi-Fi');
  });

  test('файла в Drive нет: remoteMissing, ничего не создано', async () => {
    const { drive, a } = await twoDevices();
    drive.json = null;
    expect((await a.engine.overwriteRemote(a.vault)).status).toBe('remoteMissing');
    expect(drive.json).toBeNull();
  });

  test('отмена: AbortError, Drive не тронут, движок пригоден дальше', async () => {
    const { drive, a } = await twoDevices();
    await a.edit((v) => v.add(entry('Bank')));
    const before = drive.json;
    const ctl = new AbortController();
    drive.before.set('upload', async () => { ctl.abort(); });

    await expect(a.engine.overwriteRemote(a.vault, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(drive.json).toBe(before);
    expect((await a.sync()).status).toBe('uploaded');
  });
});
