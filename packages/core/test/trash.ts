// Корзина (ADR 0013): version 4 только с корзиной, восстановление, истечение срока, матрица слияния, исключение из списков.
//   npm test
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { TRASH_DAYS, Vault, mergeEntries, trashDaysLeft, type Sodium, type VaultEntry } from '../src/sanduq';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-1';
const DAY = 24 * 3600 * 1000;
const T0 = 1_765_000_000_000;
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;
let t = T0;
const now = () => t;
const versionOf = (json: string) => JSON.parse(json).version as number;
const create = () => Vault.create(s, PW, FAST_KDF, now);
const open = (json: string) => Vault.open(s, json, PW, now);
const codes = [{ code: '1234 5678', used: false }];

test('a trashed entry keeps its fields and is gone from every list', () => {
  const v = create();
  const f = v.addFolder('Работа');
  const e = v.add({ title: 'Mail', username: 'me', password: 'p', url: 'https://example.org', folderId: f.id, notes: 'n', totp: 'otpauth://totp/x?secret=A', backupCodes: codes });
  t += 5;
  v.trash(e.id);
  const { trashed, updatedAt, ...fields } = v.trashList[0]!;
  const { updatedAt: was, ...before } = e;
  assert.deepEqual(fields, before);
  assert.deepEqual([trashed, updatedAt], [true, was + 5]);
  assert.deepEqual([v.entriesList, v.search('mail'), v.entriesIn(f.id, true), v.entriesIn('', true), v.iconHosts(0)], [[], [], [], [], []]);
  assert.equal(v.folderTree[0]!.totalEntryCount, 0);
  assert.equal(v.find(e.id), undefined);
  v.setIcon('example.org', null);
  assert.equal(v.trashList[0]!.iconFetchedAt, 0, 'no icon loading for the trash');
  assert.throws(() => v.update({ ...e, title: 'x' }));
  assert.throws(() => v.moveEntry(e.id, ''));
  v.trash(e.id);
  assert.equal(v.trashList[0]!.updatedAt, updatedAt, 'trashing twice does not extend the term');
});

test('version 4 only while the trash is not empty; the field is absent otherwise', () => {
  const v = create();
  const a = v.add({ title: 'A' }).id, b = v.add({ title: 'B', backupCodes: codes }).id;
  assert.equal(versionOf(v.save()), 3);
  v.trash(a);
  const v4 = v.save();
  assert.equal(versionOf(v4), 4);
  assert.deepEqual(open(v4).allEntries, v.allEntries);
  assert.throws(() => open(v4.replace('"version": 4', '"version": 3')), /Unsupported schema/);
  v.restore(a);
  assert.equal(versionOf(v.save()), 3);
  assert.ok(v.allEntries.every(e => !('trashed' in e)));
  v.trash(a);
  v.trash(b);
  v.emptyTrash();
  assert.deepEqual(v.trashList, []);
  assert.ok(v.allEntries.every(e => e.deleted && e.title === '' && e.backupCodes.length === 0 && !('trashed' in e)));
  assert.equal(versionOf(v.save()), 2);
});

test('restore: also into a folder deleted meanwhile; unknown, live and deleted ids do nothing', () => {
  const v = create();
  const parent = v.addFolder('Работа'), child = v.addFolder('Проект', parent.id);
  const e = v.add({ title: 'A', folderId: child.id });
  assert.equal(v.restore(e.id), undefined);
  v.trash(e.id);
  v.deleteFolder(child.id);
  const back = v.restore(e.id.toUpperCase())!;
  assert.ok(back.updatedAt > e.updatedAt);
  assert.deepEqual(v.entriesIn(parent.id, false).map(x => x.id), [e.id], 'shown in the nearest live ancestor');
  v.trash(e.id);
  v.deleteFolder(parent.id);
  v.restore(e.id);
  assert.deepEqual(v.pathOf(v.find(e.id)!.folderId), [], 'the root when no ancestor is left');
  v.trash(e.id);
  v.delete(e.id);
  assert.equal(v.restore(e.id), undefined);
  assert.equal(v.restore('nope'), undefined);
});

test('expiry: exactly after 30 days, a tombstone with the same updatedAt, only once', () => {
  const v = create();
  const e = v.add({ title: 'A', password: 'p' });
  v.trash(e.id);
  const at = v.trashList[0]!.updatedAt;
  assert.equal(trashDaysLeft(v.trashList[0]!, at), 30);
  t = at + TRASH_DAYS * DAY - 1;
  assert.equal(v.expireTrash(), false);
  assert.equal(trashDaysLeft(v.trashList[0]!, t), 1);
  t++;
  assert.deepEqual(v.trashList, [], 'hidden at once, before the write');
  assert.equal(v.expireTrash(), true);
  assert.deepEqual(v.allEntries, [{ ...v.allEntries[0]!, id: e.id, title: '', password: '', updatedAt: at, deleted: true }]);
  assert.equal(v.expireTrash(), false, 'nothing to write any more');
  assert.equal(versionOf(v.save()), 2);
});

test('expiry with a clock behind the one that trashed it: later, and never more than 30 days shown', () => {
  const v = create();
  v.trash(v.add({ title: 'A' }).id);
  t -= 10 * DAY;
  assert.equal(v.expireTrash(), false);
  assert.equal(trashDaysLeft(v.trashList[0]!, t), 30);
});

test('devices: restoring or editing beats the automatic expiry on another device, whatever the order', () => {
  const a = create();
  const id = a.add({ title: 'A', password: 'p' }).id;
  t += 1000;
  a.trash(id);
  const b = open(a.save()), c = open(a.save());
  t += 29 * DAY;
  b.restore(id);                   // не успел синхронизироваться
  t += 2 * DAY;
  assert.equal(a.expireTrash(), true);
  assert.equal(c.expireTrash(), true);
  assert.deepEqual(a.allEntries, c.allEntries, 'the same tombstone everywhere');
  assert.equal(a.tryMergeFrom(b.save()), 'merged');
  assert.equal(b.tryMergeFrom(c.save()), 'merged');
  assert.equal(a.find(id)!.password, 'p');
  assert.deepEqual(b.allEntries, a.allEntries);
});

test('devices: a merge brings nothing expired back; permanent deletion beats an earlier restore', () => {
  const a = create();
  const id = a.add({ title: 'A' }).id;
  const b = open(a.save());
  b.trash(id);
  const old = b.save();
  t += 40 * DAY;
  assert.equal(a.tryMergeFrom(old), 'merged');
  assert.equal(a.allEntries[0]!.deleted, true, 'expired in the merge itself');
  assert.equal(a.expireTrash(), false);

  const x = create(), id2 = x.add({ title: 'B' }).id;
  x.trash(id2);
  const y = open(x.save());
  t += 1;
  y.restore(id2);
  t += 1;
  x.delete(id2);
  x.tryMergeFrom(y.save());
  y.tryMergeFrom(x.save());
  assert.deepEqual([x.find(id2), y.find(id2)], [undefined, undefined]);
});

test('merge matrix: commutative, associative, idempotent; the expiry does not depend on the order', () => {
  const v = create();
  const live = v.add({ title: 'A', password: 'p1' });
  const at = (updatedAt: number, kind: 'live' | 'edited' | 'trashed' | 'trashedEdited' | 'deleted'): VaultEntry => {
    const { trashed: _, ...e } = { ...live, updatedAt, ...(kind.endsWith('dited') && { password: 'p2' }) };
    return kind === 'deleted' ? { ...e, title: '', password: '', deleted: true } : kind.startsWith('trashed') ? { ...e, trashed: true } : e;
  };
  const all = [T0 + 1, T0 + 2].flatMap(u => (['live', 'edited', 'trashed', 'trashedEdited', 'deleted'] as const).map(k => at(u, k)));
  const merge = (...es: VaultEntry[]) => es.map(e => [e]).reduce((x, y) => mergeEntries(x, y));
  const settle = (es: VaultEntry[], clock: number) => { // то, что сделает устройство с часами clock
    t = clock;
    const d = create();
    (d as unknown as { entries: Map<string, VaultEntry> }).entries = new Map(es.map(e => [e.id, e]));
    d.expireTrash();
    return d.allEntries;
  };
  for (const a of all) {
    assert.deepEqual(merge(a, a), [a]);
    for (const b of all) {
      const m = merge(a, b);
      assert.deepEqual(m, merge(b, a));
      assert.deepEqual(merge(m[0]!, b), m);
      const newer = a.updatedAt >= b.updatedAt ? a : b;
      if (a.updatedAt !== b.updatedAt) assert.deepEqual(m, [newer], 'the later action wins, whatever it is');
      else if (a.deleted || b.deleted) assert.equal(m[0]!.deleted, true);
      else assert.equal(m[0]!.trashed, a.trashed || b.trashed);
      for (const clock of [T0, T0 + 1 + 30 * DAY, T0 + 2 + 30 * DAY]) {
        const late = settle(m, clock);
        assert.deepEqual(settle(merge(settle([a], clock)[0]!, settle([b], clock)[0]!), clock), late);
        assert.deepEqual(settle(merge(settle([a], clock)[0]!, b), clock), late);
      }
      for (const c of all) assert.deepEqual(merge(m[0]!, c), merge(a, merge(b, c)[0]!));
    }
  }
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    t = T0;
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Trash: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
