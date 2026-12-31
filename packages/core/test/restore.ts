// Прежние версии: открыть ключами из keyring, сравнить с нынешним хранилищем, вернуть записи обычными правками.
//   npm test
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { MAX_FOLDER_DEPTH, Vault, VaultFormatError, type Sodium } from '../src/sanduq';
import { compareVersion, restoreFromVersion } from '../src/restore';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-1';
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;
const clock = { t: 100 };
const newVault = () => { clock.t = 100; return Vault.create(s, PW, FAST_KDF, () => clock.t); };
/** Снимок хранилища, как он лежал бы в ревизии Drive; время идёт дальше. */
const snapshot = (v: Vault) => { const json = v.save(); clock.t += 100; return json; };
const states = (cur: Vault, old: Vault) => Object.fromEntries(compareVersion(cur, old).map((i) => [i.entry.title, i.state]));

test('openVersion: current key, key from keyring, unknown key, corrupted file', () => {
  const v = newVault();
  v.add({ title: 'A' });
  const before = snapshot(v);
  const same = v.openVersion(before)!;
  assert.deepEqual(same.entriesList.map((e) => e.title), ['A']);
  same.lock();
  assert.equal(v.entriesList.length, 1); // своя копия ключа: lock() версии не трогает хранилище
  v.rotate('новый-пароль', null);
  assert.equal(v.openVersion(before)!.entriesList.length, 1); // прежний ключ — в keyring
  assert.equal(v.openVersion(newVault().save()), null);
  const broken = JSON.parse(before);
  broken.data.ct = broken.data.ct.replace(/^..../, 'AAAA');
  assert.throws(() => v.openVersion(JSON.stringify(broken)), VaultFormatError);
  assert.throws(() => v.openVersion('{'), VaultFormatError);
});

test('merging an old copy restores nothing; restoreFromVersion does, and the edit wins on every device', () => {
  const v = newVault();
  const gone = v.add({ title: 'Удалённая', password: 'p1', backupCodes: [{ code: '1234 5678', used: false }] });
  const edited = v.add({ title: 'Правленая', password: 'old' });
  const kept = v.add({ title: 'Прежняя' });
  const json = snapshot(v);
  v.delete(gone.id);
  v.update({ ...edited, password: 'new' });
  const later = v.add({ title: 'Новая' });
  const device2 = v.save();

  assert.equal(v.tryMergeFrom(json), 'merged');
  assert.equal(v.find(gone.id), undefined);
  assert.equal(v.find(edited.id)!.password, 'new');

  const old = v.openVersion(json)!;
  assert.deepEqual(states(v, old), { Удалённая: 'missing', Правленая: 'changed', Прежняя: 'same' });
  assert.deepEqual(compareVersion(v, old).find((i) => i.state === 'changed')!.fields, ['password']);

  clock.t += 100;
  assert.equal(restoreFromVersion(v, old, [gone.id, kept.id]), 1); // только выбранное; «same» не трогается
  assert.equal(v.find(edited.id)!.password, 'new');
  assert.equal(restoreFromVersion(v, old, old.entriesList.map((e) => e.id)), 1);
  assert.equal(v.find(gone.id)!.password, 'p1');
  assert.deepEqual(v.find(gone.id)!.backupCodes, [{ code: '1234 5678', used: false }]);
  assert.equal(v.find(gone.id)!.createdAt, gone.createdAt);
  assert.equal(v.find(edited.id)!.password, 'old');
  assert.ok(v.find(later.id));
  assert.equal(v.find(kept.id)!.updatedAt, kept.updatedAt);
  assert.equal(restoreFromVersion(v, old, old.entriesList.map((e) => e.id)), 0); // повтор ничего не меняет

  const other = v.openVersion(device2)!; // устройство, где запись удалена и правлена
  assert.equal(other.tryMergeFrom(v.save()), 'merged');
  assert.equal(other.find(gone.id)!.password, 'p1');
  assert.equal(other.find(edited.id)!.password, 'old');
});

test('restore beats a tombstone from a clock that runs ahead', () => {
  const v = newVault();
  const e = v.add({ title: 'A' });
  const old = v.openVersion(snapshot(v))!;
  clock.t = 10_000;
  v.delete(e.id);
  const tombstone = v.allEntries[0]!.updatedAt;
  clock.t = 500;
  assert.equal(restoreFromVersion(v, old, [e.id]), 1);
  assert.ok(v.find(e.id)!.updatedAt > tombstone);
});

test('folders: deleted ones come back once, a live one is matched by id or by name', () => {
  const v = newVault();
  const work = v.addFolder('Работа');
  const dev = v.addFolder('Разработка', work.id);
  const a = v.add({ title: 'A', folderId: dev.id });
  const b = v.add({ title: 'B', folderId: dev.id });
  const old = v.openVersion(snapshot(v))!;
  v.renameFolder(work.id, 'Офис');
  v.deleteFolder(dev.id);
  v.delete(a.id);
  assert.deepEqual(compareVersion(v, old).map((i) => [i.entry.title, i.state, i.fields.join(), i.folder.join('/')]),
    [['A', 'missing', '', 'Работа/Разработка'], ['B', 'changed', 'folder', 'Работа/Разработка']]
      .sort((x, y) => (old.entriesList.findIndex((e) => e.title === x[0]) - old.entriesList.findIndex((e) => e.title === y[0]))));
  assert.equal(restoreFromVersion(v, old, [a.id, b.id]), 2);
  const path = (id: string) => v.pathOf(v.find(id)!.folderId).map((f) => f.name).join('/');
  assert.equal(path(a.id), 'Офис/Разработка');
  assert.equal(path(b.id), 'Офис/Разработка');
  assert.equal(v.foldersList.length, 2);
  assert.ok(compareVersion(v, old).every((i) => i.state === 'same'));
});

test('a folder that no longer fits (depth limit) does not block the entry', () => {
  const v = newVault();
  const top = v.addFolder('Верх');
  const leaf = v.addFolder('Лист', top.id);
  const e = v.add({ title: 'A', folderId: leaf.id });
  const old = v.openVersion(snapshot(v))!;
  v.deleteFolder(leaf.id);
  v.delete(e.id);
  let parent = '';
  for (let i = 1; i < MAX_FOLDER_DEPTH; i++) parent = v.addFolder(`f${i}`, parent).id;
  v.moveFolder(top.id, parent);
  assert.equal(restoreFromVersion(v, old, [e.id]), 1);
  assert.equal(v.find(e.id)!.folderId, top.id);
});

test('restoreEntry refuses a live entry and an unknown folder', () => {
  const v = newVault();
  const e = v.add({ title: 'A' });
  assert.throws(() => v.restoreEntry(e, ''));
  v.delete(e.id);
  assert.throws(() => v.restoreEntry(e, 'nope'));
  assert.equal(v.find(e.id), undefined);
  assert.throws(() => v.restoreEntry(v.allEntries[0]!, '')); // tombstone: возвращать нечего
});

test('entryState; an entry deleted in the old version is neither offered nor restored', () => {
  const v = newVault();
  const e = v.add({ title: 'A' });
  assert.deepEqual([v.entryState(e.id), v.entryState('nope')], ['live', 'absent']);
  v.delete(e.id);
  assert.equal(v.entryState(e.id), 'deleted');
  const old = v.openVersion(snapshot(v))!;
  assert.deepEqual(compareVersion(v, old), []);
  assert.equal(restoreFromVersion(v, old, [e.id]), 0);
  assert.equal(v.entryState(e.id), 'deleted');
});

test('trash (ADR 0013): a trashed entry is offered as missing and comes back live; one trashed in the old version is not offered', () => {
  const v = newVault();
  const a = v.add({ title: 'A', password: 'p1' });
  const b = v.add({ title: 'B' });
  v.trash(b.id);
  const old = v.openVersion(snapshot(v))!; // B в той версии уже в корзине
  v.update({ ...a, password: 'p2' });
  v.trash(a.id);
  assert.equal(v.entryState(a.id), 'deleted');
  const device2 = v.save();

  assert.deepEqual(states(v, old), { A: 'missing' });
  clock.t += 100;
  assert.equal(restoreFromVersion(v, old, [a.id, b.id]), 1);
  assert.equal(v.find(a.id)!.password, 'p1');
  assert.deepEqual(v.trashList.map((e) => e.title), ['B']);

  const other = v.openVersion(device2)!; // устройство, где A ещё в корзине
  assert.equal(other.tryMergeFrom(v.save()), 'merged');
  assert.equal(other.find(a.id)!.password, 'p1');
  assert.deepEqual(other.trashList.map((e) => e.title), ['B']);
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  for (const [name, fn] of tests) { try { fn(); } catch (e) { console.error(`FAIL: ${name}`); throw e; } }
  console.log(`Restore: ${tests.length} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
