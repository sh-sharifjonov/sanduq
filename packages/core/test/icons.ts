// Иконки сайтов (ADR 0010): имя сайта, проверка картинки, слияние — по test-vectors/icons.json; правила хранилища.
//   npm test
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, isSiteIcon, mergeEntries, siteHost, type Sodium, type VaultEntry } from '../src/sanduq';

interface Vectors {
  hosts: [string, string][];
  icons: { name: string; icon: string; ok: boolean }[];
  merge: { name: string; a: Partial<VaultEntry>; b: Partial<VaultEntry>; icon: string; iconFetchedAt: number }[];
}
const vectors = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'test-vectors', 'icons.json'), 'utf8')) as Vectors;
const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-1';
const DAY = 86_400_000;
const PNG = Buffer.from(vectors.icons[0]!.icon, 'base64');
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;

test('siteHost: vectors', () => { for (const [url, host] of vectors.hosts) assert.equal(siteHost(url), host, url); });
test('isSiteIcon: vectors', () => { for (const v of vectors.icons) assert.equal(isSiteIcon(v.icon), v.ok, v.name); });
test('merge: vectors, both directions', () => {
  const full = (e: Partial<VaultEntry>): VaultEntry =>
    ({ id: 'e', title: 't', username: '', password: '', url: '', folderId: '', notes: '', totp: '', backupCodes: [], icon: '', iconFetchedAt: 0, createdAt: 1, updatedAt: 1, deleted: false, ...e });
  for (const v of vectors.merge) {
    const ab = mergeEntries([full(v.a)], [full(v.b)]);
    assert.deepEqual(ab, mergeEntries([full(v.b)], [full(v.a)]), v.name);
    assert.deepEqual([ab[0]!.icon, ab[0]!.iconFetchedAt], [v.icon, v.iconFetchedAt], v.name);
  }
});

test('setIcon: all entries of the site, updatedAt untouched, survives save/open', () => {
  let t = 1000;
  const v = Vault.create(s, PW, FAST_KDF, () => t);
  v.add({ title: 'A', url: 'https://a.com/1' });
  v.add({ title: 'B', url: 'a.com' });
  v.add({ title: 'Router', url: 'https://192.168.0.1' });
  v.add({ title: 'No URL' });
  assert.deepEqual(v.iconHosts(30 * DAY), [], 'a clock near zero asks for nothing');
  t = 40 * DAY;
  assert.deepEqual(v.iconHosts(30 * DAY), ['a.com'], 'one request per site, private addresses never');
  v.setIcon('a.com', PNG);
  v.setIcon('', PNG);
  const o = Vault.open(s, v.save(), PW);
  assert.deepEqual(o.entriesList.map(e => [e.title, e.icon !== '', e.iconFetchedAt, e.updatedAt]).sort(),
    [['A', true, t, 1000], ['B', true, t, 1000], ['No URL', false, 0, 1000], ['Router', false, 0, 1000]]);
  assert.deepEqual(v.iconHosts(30 * DAY), []);
  t += 31 * DAY;
  assert.deepEqual(v.iconHosts(30 * DAY), ['a.com'], 'asked again after the term');
  v.setIcon('a.com', null);
  assert.ok(v.entriesList.find(e => e.title === 'A')!.icon !== '', 'no icon this time: the old one stays');
  assert.deepEqual(v.iconHosts(30 * DAY), []);
});

test('edit keeps the icon of the same site even from a stale form, a new site clears it, delete clears it', () => {
  const v = Vault.create(s, PW, FAST_KDF);
  const stale = v.add({ title: 'A', url: 'https://a.com' });
  v.setIcon('a.com', PNG);
  assert.ok(v.update({ ...stale, password: 'x' }).icon !== '');
  const moved = v.update({ ...v.find(stale.id)!, url: 'https://b.com' });
  assert.deepEqual([moved.icon, moved.iconFetchedAt], ['', 0]);
  v.setIcon('b.com', PNG);
  v.delete(stale.id);
  assert.deepEqual([v.allEntries[0]!.icon, v.allEntries[0]!.iconFetchedAt], ['', 0]);
});

test('an icon loaded on one device does not beat an edit made on another', () => {
  let t = 1000;
  const a = Vault.create(s, PW, FAST_KDF, () => t);
  const id = a.add({ title: 'A', url: 'https://a.com', password: 'old' }).id;
  const b = Vault.open(s, a.save(), PW, () => t);
  t = 2000;
  b.update({ ...b.find(id)!, password: 'new' });
  t = 3000;
  a.setIcon('a.com', PNG);
  assert.equal(a.tryMergeFrom(b.save()), 'merged');
  assert.equal(b.tryMergeFrom(a.save()), 'merged');
  for (const v of [a, b]) assert.deepEqual([v.find(id)!.password, v.find(id)!.icon !== ''], ['new', true]);
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Site icons: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
