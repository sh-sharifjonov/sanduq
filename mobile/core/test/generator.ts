// Генератор паролей (SECURITY.md §5) — те же проверки, что PasswordGeneratorTests в C#.
// Сгенерированные пароли в вывод не попадают.
//   npm test
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { generatePassword, passwordCharSets, passwordEntropyBits, PASSWORD_CHARS, type Sodium } from '../src/sanduq';

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;
const hasAny = (p: string, set: string) => [...p].some(c => set.includes(c));

test('defaults: length 20, all sets', () => {
  const p = generatePassword(s);
  assert.equal(p.length, 20);
  const alphabet = passwordCharSets().join('');
  assert.ok([...p].every(c => alphabet.includes(c)));
});

test('length is respected and validated', () => {
  for (const n of [8, 57, 128]) assert.equal(generatePassword(s, { length: n }).length, n);
  for (const n of [7, 129, 0, 12.5]) assert.throws(() => generatePassword(s, { length: n }), RangeError);
  assert.throws(() => generatePassword(s, { lowercase: false, uppercase: false, digits: false, symbols: false }), RangeError);
});

test('every selected set is present, even at minimum length', () => {
  const sets = passwordCharSets();
  for (let i = 0; i < 2000; i++) {
    const p = generatePassword(s, { length: 8 });
    assert.ok(sets.every(set => hasAny(p, set)), 'a selected set is missing');
  }
});

test('only selected sets are used', () => {
  const only = { lowercase: false, uppercase: false, digits: false, symbols: false };
  for (const key of ['lowercase', 'uppercase', 'digits', 'symbols'] as const) {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword(s, { ...only, [key]: true, length: 64 });
      assert.ok([...p].every(c => PASSWORD_CHARS[key].includes(c)), 'character outside the selected set');
    }
  }
});

test('excludeSimilar removes Il1O0', () => {
  assert.ok(passwordCharSets({ excludeSimilar: true }).every(set => !hasAny(set, PASSWORD_CHARS.similar)));
  for (let i = 0; i < 200; i++)
    assert.ok(!hasAny(generatePassword(s, { excludeSimilar: true, length: 128 }), PASSWORD_CHARS.similar), 'similar character present');
});

test('alphabet sizes and entropy', () => {
  assert.equal(passwordCharSets().join('').length, 85);
  assert.equal(passwordCharSets({ excludeSimilar: true }).join('').length, 80);
  assert.ok(Math.abs(passwordEntropyBits() - 20 * Math.log2(85)) < 1e-9);
});

test('characters are uniformly distributed (chi-square)', () => {
  // 85 символов, 40 000 выборок; χ², 84 степени свободы, критическое для p = 1e-6 ≈ 165.
  const alphabet = passwordCharSets().join('');
  const counts = new Map<string, number>([...alphabet].map(c => [c, 0]));
  const passwords = 2000;
  for (let i = 0; i < passwords; i++) for (const c of generatePassword(s)) counts.set(c, counts.get(c)! + 1);
  const expected = (passwords * 20) / alphabet.length;
  let chi2 = 0;
  for (const o of counts.values()) chi2 += ((o - expected) ** 2) / expected;
  assert.ok(chi2 < 165, `chi-square ${chi2.toFixed(1)} too high — distribution is biased`);
});

test('positions match uniform distribution over valid passwords', () => {
  // P(позиция — строчная | все наборы есть) — точно, включением-исключением (≈ 0.2812, а не 26/85).
  const length = 8, n = 20000, sizes = [26, 26, 10, 23];
  const count = (firstLower: boolean) => {
    let total = 0;
    for (let mask = 0; mask < 16; mask++) {
      if (firstLower && (mask & 1)) continue;
      const avail = sizes.reduce((acc, sz, i) => (mask & (1 << i) ? acc : acc + sz), 0);
      const bits = [0, 1, 2, 3].filter(i => mask & (1 << i)).length;
      total += (bits % 2 ? -1 : 1) * (firstLower ? 26 * avail ** (length - 1) : avail ** length);
    }
    return total;
  };
  const p = count(true) / count(false);
  let first = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const pw = generatePassword(s, { length });
    if (PASSWORD_CHARS.lowercase.includes(pw[0])) first++;
    if (PASSWORD_CHARS.lowercase.includes(pw[length - 1])) last++;
  }
  const sigma = Math.sqrt(n * p * (1 - p));
  for (const x of [first, last]) assert.ok(Math.abs(x - n * p) < 6 * sigma, `position bias: ${x} vs ${(n * p).toFixed(0)}`);
});

test('passwords are distinct', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    const p = generatePassword(s);
    assert.ok(!seen.has(p), 'duplicate password');
    seen.add(p);
  }
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}: ${(e as Error).message}`); }
  }
  console.log(`Password generator: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
