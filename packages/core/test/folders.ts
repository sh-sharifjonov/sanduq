// Папки и теги (VAULT_FORMAT.md §4.1, §5.2): общие векторы с C# + операции ядра.
//   npm test
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import {
  Vault, MAX_FOLDER_DEPTH, mergeEntries, mergeFolders, normalizeTags, resolveFolders,
  type Sodium, type VaultEntry, type VaultFolder,
} from '../src/sanduq';

const vectors = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'test-vectors', 'folders-and-tags.json'), 'utf8'));
const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);

let s: Sodium;
const clock = { t: 100 };
const newVault = () => { clock.t = 100; return Vault.create(s, 'pw', FAST_KDF, () => clock.t); };
const sortedObj = (m: ReadonlyMap<string, unknown>) => Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : 1)));
const sortKeys = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

// ---- общие векторы ----
for (const c of vectors.resolve) {
  test(`vector: ${c.name}`, () => {
    const r = resolveFolders(c.folders);
    assert.deepEqual(sortedObj(r.parents), sortKeys(c.expect.parents));
    assert.deepEqual(sortedObj(r.depths), sortKeys(c.expect.depths));
    const got = Object.fromEntries(c.entries.map((e: { id: string; folderId: string }) => [e.id, r.folderOf(e.folderId)]));
    assert.deepEqual(sortKeys(got), sortKeys(c.expect.entryFolders));
    assert.deepEqual(sortedObj(resolveFolders([...c.folders].reverse()).parents), sortedObj(r.parents));
  });
}
test('vector: tags', () => {
  for (const c of vectors.tags) assert.deepEqual(normalizeTags(c.input), c.expect);
});

// ---- операции ----
test('addFolder: id, timestamps, trimmed name, parent', () => {
  const v = newVault();
  const work = v.addFolder('  Работа ');
  const dev = v.addFolder('Разработка', work.id.toUpperCase());
  assert.equal(work.name, 'Работа');
  assert.equal(dev.parentId, work.id);
  assert.equal(work.createdAt, 100);
  assert.match(work.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('addFolder: invalid names, unknown parent, max depth', () => {
  const v = newVault();
  for (const n of ['', '   ', 'a/b', 'x'.repeat(65)]) assert.throws(() => v.addFolder(n), RangeError);
  v.addFolder('x'.repeat(64));
  assert.throws(() => v.addFolder('x', 'nope'));
  let parent = '';
  for (let i = 0; i < MAX_FOLDER_DEPTH; i++) parent = v.addFolder(`l${i + 1}`, parent).id;
  assert.throws(() => v.addFolder('l9', parent), RangeError);
});

test('renameFolder: monotonic updatedAt', () => {
  const v = newVault();
  clock.t = 1000;
  const f = v.addFolder('a');
  clock.t = 500;
  const r = v.renameFolder(f.id, 'b');
  assert.equal(r.name, 'b');
  assert.equal(r.updatedAt, 1001);
});

test('moveFolder: not into self/descendant, depth limit', () => {
  const v = newVault();
  const a = v.addFolder('a'), b = v.addFolder('b', a.id), c = v.addFolder('c', b.id);
  assert.throws(() => v.moveFolder(a.id, a.id), RangeError);
  assert.throws(() => v.moveFolder(a.id, c.id), RangeError);
  assert.equal(v.moveFolder(c.id, '').parentId, '');

  let deep = '';
  for (let i = 0; i < 6; i++) deep = v.addFolder(`l${i + 1}`, deep).id;
  const x = v.addFolder('x'), y = v.addFolder('y', x.id);
  v.addFolder('z', y.id);
  assert.throws(() => v.moveFolder(x.id, deep), RangeError);
  v.moveFolder(y.id, deep);
});

test('deleteFolder: tombstone keeps parentId, content goes to ancestor', () => {
  const v = newVault();
  const work = v.addFolder('Работа'), dev = v.addFolder('Разработка', work.id), sub = v.addFolder('Серверы', dev.id);
  const e = v.add({ title: 'GitHub', folderId: dev.id });
  v.deleteFolder(dev.id);
  const tomb = v.allFolders.find(f => f.id === dev.id)!;
  assert.deepEqual([tomb.deleted, tomb.name, tomb.parentId, tomb.updatedAt], [true, '', work.id, 101]);
  assert.equal(v.findFolder(dev.id), undefined);
  assert.equal(v.find(e.id)!.folderId, dev.id);
  assert.deepEqual(v.entriesIn(work.id, false).map(x => x.id), [e.id]);
  assert.equal(v.resolve().parents.get(sub.id), work.id);
  v.deleteFolder(dev.id);
});

test('entries: folder validation on add/update/move, tombstone clears folderId', () => {
  const v = newVault();
  assert.throws(() => v.add({ folderId: 'nope' }));
  const f = v.addFolder('f');
  const e = v.add({ title: 'x', folderId: f.id, tags: ['a'] });
  v.deleteFolder(f.id);
  const u = v.update({ ...e, title: 'y' });            // висячая ссылка от синхронизации — можно
  assert.equal(u.folderId, f.id);
  assert.throws(() => v.update({ ...u, folderId: 'other' }));
  assert.throws(() => v.moveEntry(e.id, 'nope'));
  const g = v.addFolder('g');
  const moved = v.moveEntry(e.id, g.id.toUpperCase());
  assert.equal(moved.folderId, g.id);
  assert.equal(moved.updatedAt, u.updatedAt + 1);
  v.delete(e.id);
  const tomb = v.allEntries.find(x => x.id === e.id)!;
  assert.deepEqual([tomb.folderId, tomb.tags], ['', []]);
});

test('entriesIn: direct and recursive', () => {
  const v = newVault();
  const a = v.addFolder('a'), b = v.addFolder('b', a.id);
  const root = v.add({ title: 'root' }), inA = v.add({ folderId: a.id }), inB = v.add({ folderId: b.id });
  assert.deepEqual(v.entriesIn('', false).map(e => e.id), [root.id]);
  assert.equal(v.entriesIn('', true).length, 3);
  assert.deepEqual(v.entriesIn(a.id, false).map(e => e.id), [inA.id]);
  assert.deepEqual(v.entriesIn(a.id, true).map(e => e.id).sort(), [inA.id, inB.id].sort());
  assert.throws(() => v.entriesIn('nope', false));
});

test('folderTree: sorted by name, counts', () => {
  const v = newVault();
  const work = v.addFolder('работа'), home = v.addFolder('Дом'), dev = v.addFolder('Dev', work.id);
  v.add({ folderId: work.id }); v.add({ folderId: dev.id }); v.add({ folderId: dev.id });
  v.delete(v.add({ folderId: dev.id }).id);
  const tree = v.folderTree;
  assert.deepEqual(tree.map(n => n.folder.name), ['Дом', 'работа']);
  assert.equal(tree[0].folder.id, home.id);
  assert.deepEqual([tree[1].entryCount, tree[1].totalEntryCount, tree[1].depth], [1, 3, 1]);
  const d = tree[1].children[0];
  assert.deepEqual([d.folder.id, d.entryCount, d.totalEntryCount, d.depth], [dev.id, 2, 2, 2]);
  assert.deepEqual(v.pathOf(dev.id).map(f => f.name), ['работа', 'Dev']);
  assert.deepEqual(v.pathOf('nope'), []);
});

test('tags: normalized on add/update, too long rejected, counts', () => {
  const v = newVault();
  const e = v.add({ tags: [' Dev', 'dev', '', '2FA'] });
  assert.deepEqual(e.tags, ['dev', '2fa']);
  assert.deepEqual(v.update({ ...e, tags: ['ВАЖНОЕ '] }).tags, ['важное']);
  assert.throws(() => v.add({ tags: ['t'.repeat(33)] }), RangeError);
  v.add({ tags: ['web', 'важное'] });
  v.add({ tags: ['bank'] });
  v.delete(v.add({ tags: ['bank', 'old'] }).id);
  assert.deepEqual(v.tags, [{ tag: 'важное', count: 2 }, { tag: 'bank', count: 1 }, { tag: 'web', count: 1 }]);
});

// ---- слияние (§5.1, §5.2) — те же случаи, что FolderTests в C# ----
const F = (id: string, updatedAt: number, name = 'f', parentId = '', deleted = false): VaultFolder =>
  ({ id, name, parentId, createdAt: 1, updatedAt, deleted });

test('mergeFolders: newer wins, delete wins on tie, no resurrection', () => {
  assert.equal(mergeFolders([F('a', 1, 'old')], [F('a', 2, 'new')])[0].name, 'new');
  assert.equal(mergeFolders([F('a', 5, 'x')], [F('a', 5, '', '', true)])[0].deleted, true);
  assert.equal(mergeFolders([F('a', 9, '', '', true)], [F('a', 3, 'stale')])[0].deleted, true);
});

test('mergeFolders: commutative, tie-break by name then parentId', () => {
  const left = [F('a', 5, 'x'), F('b', 1), F('c', 7, 'same', 'p1')];
  const right = [F('a', 5, 'y'), F('b', 2), F('c', 7, 'same', 'p2'), F('D', 1)];
  const lr = mergeFolders(left, right);
  assert.deepEqual(lr, mergeFolders(right, left));
  assert.deepEqual(lr.map(f => f.id), ['a', 'b', 'c', 'd']);
  assert.equal(lr[0].name, 'y');
  assert.equal(lr[2].parentId, 'p2');
});

test('mergeEntries: tie-break includes folderId', () => {
  const a: VaultEntry = { id: 'e', title: 't', username: '', password: '', url: '', folderId: 'f1', notes: '', tags: [], createdAt: 1, updatedAt: 5, deleted: false };
  const b = { ...a, folderId: 'f2' };
  assert.equal(mergeEntries([a], [b])[0].folderId, 'f2');
  assert.equal(mergeEntries([b], [a])[0].folderId, 'f2');
});

test('mergeFrom: folder deleted on one device, entry added on other — not lost', () => {
  const desktop = newVault();
  const work = desktop.addFolder('Работа'), dev = desktop.addFolder('Разработка', work.id);
  const initial = desktop.save();
  const phone = Vault.open(s, initial, 'pw', () => clock.t);
  clock.t = 2000;
  const e = phone.add({ title: 'GitHub', folderId: dev.id });
  const phoneJson = phone.save();
  desktop.deleteFolder(dev.id);
  desktop.mergeFrom(phoneJson, 'pw');
  assert.equal(desktop.findFolder(dev.id), undefined);
  assert.deepEqual(desktop.entriesIn(work.id, false).map(x => x.id), [e.id]);
  assert.equal(desktop.folderTree[0].totalEntryCount, 1);
});

test('payload without folders/folderId reads as root', () => {
  // Файл в старой форме v1: без folders и folderId.
  const v = newVault();
  v.add({ title: 'x' });
  const env = JSON.parse(v.save());
  const nonce = s.randombytes_buf(24);
  const ad = s.from_string(`sanduq/1/argon2id13/${env.kdf.ops}/${env.kdf.mem}/${env.kdf.salt}/data`);
  const plain = s.from_string(JSON.stringify({ schema: 1, entries: [{ id: 'A1', title: 'x', tags: [' X ', 'x'], createdAt: 1, updatedAt: 1 }] }));
  // Ключ хранилища недоступен снаружи — шифруем тем же ключом через приватное поле (только в тесте).
  const key = (v as unknown as { vaultKey: Uint8Array }).vaultKey;
  env.data = { nonce: s.to_base64(nonce, s.base64_variants.ORIGINAL),
    ct: s.to_base64(s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, ad, null, nonce, key), s.base64_variants.ORIGINAL) };
  const opened = Vault.open(s, JSON.stringify(env), 'pw');
  assert.deepEqual(opened.allFolders, []);
  const e = opened.entriesList[0];
  assert.deepEqual([e.id, e.folderId, e.tags], ['a1', '', ['x']]);
  assert.deepEqual(opened.folderTree, []);
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Folders & tags: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
