// Корзина (ADR 0013) через SyncEngine: истечение срока пишется в Drive один раз и не отменяет восстановление.
import { TRASH_DAYS, Vault } from '../../core/src/sanduq';
import { Device, FakeRemoteStorage, PASSWORD, entry, sodiumReady } from './syncHelpers';

const DAY = 24 * 3600 * 1000;
let clock: number;
beforeEach(() => {
  clock = Date.UTC(2026, 11, 1);
  jest.spyOn(Date, 'now').mockImplementation(() => clock++);
});
afterEach(() => jest.restoreAllMocks());

/** Запись в корзине на обоих устройствах, всё загружено. */
async function trashed() {
  const drive = new FakeRemoteStorage();
  const a = await Device.create(drive, PASSWORD);
  await a.edit((v) => v.add(entry('Mail')));
  await a.sync();
  const b = await Device.openFromDrive(drive, PASSWORD);
  const id = a.vault.entriesList[0]!.id;
  await a.edit((v) => v.trash(id));
  expect((await a.sync()).status).toBe('uploaded');
  expect((await b.sync()).status).toBe('merged');
  await a.sync();   // upToDate или merged: зависит от того, загружал ли b результат слияния (SYNC.md)
  expect(b.titles).toEqual([]);
  expect(b.vault.trashList.map((e) => e.title)).toEqual(['Mail']);
  return { drive, a, b, id };
}
const inDrive = async (drive: FakeRemoteStorage) => Vault.open(await sodiumReady(), drive.json!, PASSWORD);

test('срок истёк: один upload со стёртыми полями, дальше синк ничего не пишет', async () => {
  const { drive, a, b, id } = await trashed();
  await b.sync();
  await a.sync();
  await a.sync();
  const uploads = drive.uploadCalls;
  clock += TRASH_DAYS * DAY;
  expect((await a.sync()).status).toBe('uploaded');
  expect(drive.uploadCalls).toBe(uploads + 1);
  expect(JSON.parse(drive.json!).version).toBe(2);
  expect((await inDrive(drive)).allEntries).toMatchObject([{ id, title: '', deleted: true }]);
  const writes = a.local.vaultWrites;
  for (let i = 0; i < 3; i++) expect((await a.sync()).status).toBe('upToDate');
  expect([drive.uploadCalls, a.local.vaultWrites]).toEqual([uploads + 1, writes]);
  await b.sync();
  expect(b.vault.allEntries).toEqual(a.vault.allEntries);
});

test('срок истекает и без сети: локальный файл уже без секретов', async () => {
  const { drive, a } = await trashed();
  clock += TRASH_DAYS * DAY;
  drive.failNext.set('info', new TypeError('Network request failed'));
  expect((await a.sync()).status).toBe('offline');
  expect(Vault.open(await sodiumReady(), a.local.vault!, PASSWORD).allEntries).toMatchObject([{ title: '', deleted: true }]);
  expect(a.local.state.dirty).toBe(true);
});

test('восстановили без сети до срока, на другом устройстве срок истёк — запись остаётся', async () => {
  const { a, b, id } = await trashed();
  clock += (TRASH_DAYS - 1) * DAY;
  await b.edit((v) => v.restore(id));
  clock += 2 * DAY;
  await a.sync();
  expect(a.vault.allEntries[0]!.deleted).toBe(true);
  await b.sync();
  await a.sync();
  expect([a.titles, b.titles]).toEqual([['Mail'], ['Mail']]);
});
