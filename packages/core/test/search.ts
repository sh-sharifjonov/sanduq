// Поиск (ARCHITECTURE.md §2): общие с C# векторы test-vectors/search.json + поведение на операциях.
//   npm test
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, mergeEntries, type Sodium, type VaultEntry } from '../src/sanduq';

const vectors = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'test-vectors', 'search.json'), 'utf8'));
const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);

let s: Sodium;
const clock = { t: 100 };
const newVault = () => { clock.t = 100; return Vault.create(s, 'pw', FAST_KDF, () => { clock.t += 1; return clock.t; }); };

/** Записи вектора — как из файла: с нормализацией (mergeEntries нормализует), через приватное поле (только в тесте). */
const loadVault = () => {
  const v = newVault();
  const entries = mergeEntries([], vectors.entries as VaultEntry[]);
  (v as unknown as { entries: Map<string, VaultEntry> }).entries = new Map(entries.map(e => [e.id, e]));
  return v;
};

for (const c of vectors.cases) {
  test(`vector: ${c.name}`, () => {
    assert.deepEqual(loadVault().search(c.query).map(e => e.id), c.expect);
  });
}

test('search sees edits and deletes', () => {
  const v = newVault();
  const a = v.add({ title: 'Alpha' });
  v.add({ title: 'Beta', tags: ['alpha-tag'] });
  assert.equal(v.search('ALPHA').length, 1); // tags are not searched (ADR 0008, decision 9)
  v.update({ ...a, title: 'Gamma' });
  assert.deepEqual(v.search('alpha'), []);
  assert.deepEqual(v.search('gam').map(e => e.title), ['Gamma']);
  v.delete(a.id);
  assert.deepEqual(v.search('gamma'), []);
});

test('search does not match password or notes', () => {
  const v = newVault();
  v.add({ title: 't', password: 'hunter2', notes: 'my notes' });
  assert.deepEqual(v.search('hunter2'), []);
  assert.deepEqual(v.search('notes'), []);
});

test('empty query returns entriesList', () => {
  const v = loadVault();
  assert.deepEqual(v.search(''), v.entriesList);
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Search: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
