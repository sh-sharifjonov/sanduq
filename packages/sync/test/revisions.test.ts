// Ревизии Drive и ротация (ADR 0008, решение 6): список/удаление, отметка в sync-state, удаление после загрузки, повтор.
import { GoogleDriveRemote, type TokenProvider } from '../src/GoogleDriveRemote';
import { Vault } from '../../core/src/sanduq';
import { SyncEngine } from '../src/SyncEngine';
import { RemoteStorageError } from '../src/syncTypes';
import { Device, FakeDrive, FakeRemoteStorage, PASSWORD, entry, sodiumReady } from './syncHelpers';

const tokens: TokenProvider = { getAccessToken: async () => 'tok', refreshAccessToken: async () => 'tok2' };
const NEW_PASSWORD = 'новый-пароль-2';

async function twoDevices() {
  const remote = new FakeRemoteStorage();
  const a = await Device.create(remote, PASSWORD);
  await a.edit((v) => v.add(entry('один')));
  expect((await a.sync()).status).toBe('uploaded');
  await a.edit((v) => v.add(entry('два')));
  expect((await a.sync()).status).toBe('uploaded');
  expect(remote.revisions).toHaveLength(2);
  return { remote, a };
}

const rotate = async (d: Device, purge: boolean) => {
  d.vault.rotate(NEW_PASSWORD, null);
  await d.engine.saveRotated(d.vault, purge);
};

describe('GoogleDriveRemote: ревизии', () => {
  function setup() {
    const drive = new FakeDrive();
    drive.add('f1', '{}', 1, 1000);
    drive.revisions.set('f1', [1, 2, 3].map((n) => ({ id: `r${n}`, modified: n * 1000 })));
    return { drive, remote: new GoogleDriveRemote(tokens, drive.fetch) };
  }

  test('listRevisions: все страницы, старые первыми, только Drive API', async () => {
    const { drive, remote } = setup();
    drive.serverPageSize = 2;
    expect(await remote.listRevisions('f1')).toEqual([
      { id: 'r1', modifiedTime: 1000 }, { id: 'r2', modifiedTime: 2000 }, { id: 'r3', modifiedTime: 3000 },
    ]);
    expect(drive.requests.every((r) => r.url.startsWith('https://www.googleapis.com/drive/v3/files/f1/revisions'))).toBe(true);
  });

  test('deleteRevision удаляет; уже удалённая (404) — не ошибка; текущая — forbidden', async () => {
    const { drive, remote } = setup();
    await remote.deleteRevision('f1', 'r1');
    await remote.deleteRevision('f1', 'r1');
    expect((await remote.listRevisions('f1')).map((r) => r.id)).toEqual(['r2', 'r3']);
    await expect(remote.deleteRevision('f1', 'r3')).rejects.toMatchObject({ kind: 'forbidden' });
    expect(drive.revisions.get('f1')).toHaveLength(2);
  });

  test('отсутствие сети — transient', async () => {
    const { drive, remote } = setup();
    drive.throwNext = new TypeError('offline');
    await expect(remote.listRevisions('f1')).rejects.toBeInstanceOf(RemoteStorageError);
  });
});

describe('SyncEngine: ревизии после ротации', () => {
  test('галочка стоит: после загрузки на новом ключе прежние ревизии удалены, отметка снята', async () => {
    const { remote, a } = await twoDevices();
    await rotate(a, true);
    expect((await a.sync()).status).toBe('uploaded');
    expect(remote.revisions.map((r) => r.id)).toEqual(['rev-3']);
    expect((await a.engine.getState()).rotation).toBeNull();
    expect(await a.engine.oldRevisions()).toBeNull();
  });

  test('галочка снята: ревизии остаются, считаются, «Удалить сейчас» их удаляет', async () => {
    const { remote, a } = await twoDevices();
    await rotate(a, false);
    await a.sync();
    expect(remote.revisions).toHaveLength(3);
    expect(await a.engine.oldRevisions()).toEqual({ count: 2, until: 3000 + 30 * 24 * 3600 * 1000 });
    await a.engine.deleteOldRevisions();
    expect(remote.revisions.map((r) => r.id)).toEqual(['rev-3']);
    expect(await a.engine.oldRevisions()).toBeNull();
  });

  test('неудача удаления не отменяет ротацию; повтор при следующем синке', async () => {
    const { remote, a } = await twoDevices();
    await rotate(a, true);
    remote.failNext.set('deleteRevision', new RemoteStorageError('transient', 'x'));
    expect((await a.sync()).status).toBe('uploaded');
    expect(remote.revisions).toHaveLength(3);       // попытка удаления упала, ничего не удалено
    expect((await a.engine.getState()).rotation).toMatchObject({ purge: true, uploadedAt: 3000 });
    expect((await a.sync()).status).toBe('upToDate');
    expect(remote.revisions.map((r) => r.id)).toEqual(['rev-3']);
    expect((await a.engine.getState()).rotation).toBeNull();
  });

  test('загрузка снимка, снятого до ротации, не считается «первой на новом ключе»', async () => {
    const { remote, a } = await twoDevices();
    await a.edit((v) => v.add(entry('три')));
    remote.before.set('upload', async () => { await rotate(a, true); });   // ротация посреди загрузки
    expect((await a.sync()).status).toBe('uploaded');
    expect((await a.engine.getState()).rotation).toEqual({ uploadedAt: null, purge: true });
    expect(remote.revisions).toHaveLength(3);
    expect((await a.sync()).status).toBe('uploaded');
    expect(remote.revisions.map((r) => r.id)).toEqual(['rev-4']);
  });

  test('отметка переживает перезапуск: в sync-state', async () => {
    const { a } = await twoDevices();
    await rotate(a, false);
    expect(a.local.state.rotation).toEqual({ uploadedAt: null, purge: false });
    await a.sync();
    expect(a.local.state.rotation).toEqual({ uploadedAt: 3000, purge: false });
  });

  test('режим «только Drive»: downloadRemote при следующем открытии не теряет отметку', async () => {
    const { remote, a } = await twoDevices();
    await rotate(a, false);
    await a.sync();
    const sodium = await sodiumReady();
    const engine = new SyncEngine({ remote, local: a.local, sodium: async () => sodium });   // новый запуск
    expect(await engine.downloadRemote()).not.toBeNull();
    expect((await engine.getState()).rotation).toEqual({ uploadedAt: 3000, purge: false });
    expect(await engine.oldRevisions()).toMatchObject({ count: 2 });
  });

  test('синк со старым объектом Vault после ротации ничего не загружает и не затирает файл', async () => {
    const { remote, a } = await twoDevices();
    const next = Vault.open(await sodiumReady(), a.vault.save(), PASSWORD);
    next.rotate(NEW_PASSWORD, null);
    await a.engine.saveRotated(next, true, a.vault);
    expect((await a.sync()).status).not.toBe('uploaded');          // старый ключ в Drive не уходит
    await expect(a.engine.saveLocal(a.vault)).rejects.toThrow();
    expect(remote.revisions).toHaveLength(2);
    expect((await a.engine.sync(next)).status).toBe('uploaded');
    expect(remote.revisions.map((r) => r.id)).toEqual(['rev-3']);
  });

  test('без ротации ревизии не трогаются и в Drive за ними не ходят', async () => {
    const { remote, a } = await twoDevices();
    await a.sync();
    expect(remote.revisionCalls).toEqual({ list: 0, delete: 0 });
    expect(await a.engine.oldRevisions()).toBeNull();
  });
});

describe('SyncEngine: needsPassword и vaultId', () => {
  test('пароль сменили на другом устройстве — sameVault: true', async () => {
    const remote = new FakeRemoteStorage();
    const a = await Device.create(remote, PASSWORD);
    await a.sync();
    const b = await Device.openFromDrive(remote, PASSWORD);
    await rotate(a, false);
    expect((await a.sync()).status).toBe('uploaded');
    await b.edit((v) => v.add(entry('b')));
    expect(await b.sync()).toMatchObject({ status: 'needsPassword', sameVault: true });
  });

  test('в Drive другое хранилище — sameVault: false', async () => {
    const remote = new FakeRemoteStorage();
    const a = await Device.create(remote, PASSWORD);
    await a.sync();
    const other = await Device.create(new FakeRemoteStorage(), 'другой-пароль-3');
    remote.writeExternally(other.vault.save());
    await a.edit((v) => v.add(entry('a')));
    expect(await a.sync()).toMatchObject({ status: 'needsPassword', sameVault: false });
  });
});
