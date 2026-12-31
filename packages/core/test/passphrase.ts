// Генератор фраз (SECURITY.md §5): список EFF, параметры, равномерность, энтропия. Сами фразы в вывод не попадают.
//   npm test
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import _sodium from 'libsodium-wrappers-sumo';
import { DEFAULT_PASSWORD_OPTIONS, passwordEntropyBits, type Sodium } from '../src/sanduq';
import {
  DEFAULT_GENERATOR_OPTIONS, DEFAULT_PASSPHRASE_OPTIONS, PASSPHRASE_LIMITS, PASSPHRASE_SEPARATORS,
  generatePassphrase, generateSecret, generatorEntropyBits, passphraseEntropyBits, passphraseWords,
} from '../src/passphrase';

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;
const plain = { separator: ' ', capitalize: false, digit: false } as const;

test('word list is the EFF large list, byte for byte (SHA-256 of the original file with dice numbers)', () => {
  const words = passphraseWords();
  assert.equal(words.length, 7776);
  assert.equal(new Set(words).size, 7776);
  const dice = (i: number) => [1296, 216, 36, 6, 1].map(p => Math.floor(i / p) % 6 + 1).join('');
  const file = words.map((w, i) => `${dice(i)}\t${w}\n`).join('');
  assert.equal(createHash('sha256').update(file).digest('hex'), 'addd35536511597a02fa0a9ff1e5284677b8883b83e986e43f15a3db996b903e');
});

test('words are typable on any keyboard and none is a prefix of another (no separator is unambiguous)', () => {
  const sorted = [...passphraseWords()].sort();
  assert.ok(sorted.every(w => /^[a-z][a-z-]*[a-z]$/.test(w)));
  for (let i = 1; i < sorted.length; i++) assert.ok(!sorted[i].startsWith(sorted[i - 1]), 'prefix found');
});

test('defaults: 6 capitalised words, "-", one digit after a word, at least 77 bits', () => {
  const lower = new Set(passphraseWords());
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  for (let i = 0; i < 300; i++) {
    const p = generatePassphrase(s);
    assert.equal(p.replace(/\D/g, '').length, 1);
    // Дефис есть и внутри четырёх слов списка — убираем их, прежде чем делить фразу.
    const parts = p.replace(/(Drop-down|Felt-tip|T-shirt|Yo-yo)/g, w => w.replace('-', '~')).split('-');
    assert.equal(parts.length, 6);
    for (const x of parts) {
      const w = x.replace('~', '-').replace(/\d$/, '');
      assert.ok(lower.has(w.toLowerCase()) && w === cap(w.toLowerCase()), 'unexpected word');
    }
  }
  assert.ok(passphraseEntropyBits({ digit: false }) >= 77);
});

test('word count, separators and flags are respected', () => {
  const lower = new Set(passphraseWords());
  for (const words of [5, 6, 12]) {
    const p = generatePassphrase(s, { ...plain, words }).split(' ');
    assert.equal(p.length, words);
    assert.ok(p.every(w => lower.has(w)));
  }
  for (const separator of ['.', '_', ' '] as const) assert.equal(generatePassphrase(s, { separator, words: 7 }).split(separator).length, 7);
  assert.match(generatePassphrase(s, { ...plain, separator: '' }), /^[a-z-]+$/);
});

test('invalid options are rejected', () => {
  for (const words of [PASSPHRASE_LIMITS.minWords - 1, PASSPHRASE_LIMITS.maxWords + 1, 0, 6.5, NaN]) {
    assert.throws(() => generatePassphrase(s, { words }), RangeError);
    assert.throws(() => passphraseEntropyBits({ words }), RangeError);
  }
  assert.throws(() => generatePassphrase(s, { separator: 'a' as never }), RangeError);
  assert.ok(PASSPHRASE_SEPARATORS.every(x => !/[a-z0-9]/i.test(x)));
});

test('entropy is that of the choice: words and the digit count, case and separator do not', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(passphraseEntropyBits({ words: 6, digit: false }), 6 * Math.log2(7776));
  near(passphraseEntropyBits({ words: 6, digit: true }), 6 * Math.log2(7776) + Math.log2(60));
  near(passphraseEntropyBits({ ...plain, words: 8 }), passphraseEntropyBits({ words: 8, digit: false, separator: '', capitalize: true }));
  assert.ok(passphraseEntropyBits({ words: PASSPHRASE_LIMITS.minWords, digit: false }) >= 60);
});

test('words are picked uniformly (chi-square)', () => {
  // 7776 слов, 120 000 выборок (≈15 на слово); χ², 7775 степеней свободы (σ ≈ 125), критическое для p = 1e-6 ≈ 8385.
  const counts = new Map<string, number>();
  const phrases = 10000;
  for (let i = 0; i < phrases; i++) for (const w of generatePassphrase(s, { ...plain, words: 12 }).split(' ')) counts.set(w, (counts.get(w) ?? 0) + 1);
  const expected = phrases * 12 / 7776;
  let chi2 = 0;
  for (const w of passphraseWords()) chi2 += ((counts.get(w) ?? 0) - expected) ** 2 / expected;
  assert.ok(chi2 < 8385, `chi-square ${chi2.toFixed(0)} too high — distribution is biased`);
});

test('digit value and place are uniform', () => {
  const n = 12000, digits = Array<number>(10).fill(0), places = Array<number>(6).fill(0);
  for (let i = 0; i < n; i++) {
    const parts = generatePassphrase(s, { ...plain, digit: true }).split(' ');
    const at = parts.findIndex(w => /\d$/.test(w));
    places[at]++;
    digits[Number(parts[at].slice(-1))]++;
  }
  for (const c of [digits, places]) {
    const p = 1 / c.length, sigma = Math.sqrt(n * p * (1 - p));
    assert.ok(c.every(x => Math.abs(x - n * p) < 6 * sigma), 'digit bias');
  }
});

test('no modulo bias: values above the largest multiple of 7776 are drawn again', () => {
  // 2^32 = 7776 × 552336 + 2560: 0xFFFFFFFF обязано быть отброшено, следующее значение (0) — первое слово.
  const stream = (values: number[]) => ({
    randombytes_buf: () => { const v = values.length > 1 ? values.shift()! : values[0]; return Uint8Array.of(v >>> 24, v >>> 16, v >>> 8, v); },
    memzero: () => {},
  }) as unknown as Sodium;
  const limit = 7776 * 552336;
  const words = passphraseWords();
  assert.equal(generatePassphrase(stream([0xffffffff, limit, 0]), plain), Array(6).fill(words[0]).join(' '));
  assert.equal(generatePassphrase(stream([limit - 1]), plain), Array(6).fill(words[7775]).join(' '));
});

test('generateSecret switches between a password and a passphrase; entropy follows', () => {
  assert.equal(generateSecret(s, DEFAULT_GENERATOR_OPTIONS).length, DEFAULT_PASSWORD_OPTIONS.length);
  assert.equal(generatorEntropyBits(DEFAULT_GENERATOR_OPTIONS), passwordEntropyBits());
  const phrase = { ...DEFAULT_GENERATOR_OPTIONS, kind: 'passphrase', passphrase: { ...DEFAULT_PASSPHRASE_OPTIONS, separator: ' ' } } as const;
  assert.equal(generateSecret(s, phrase).split(' ').length, 6);
  assert.equal(generatorEntropyBits(phrase), passphraseEntropyBits());
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}: ${(e as Error).message}`); }
  }
  console.log(`Passphrase generator: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
