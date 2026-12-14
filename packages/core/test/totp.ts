// TOTP: векторы RFC 6238 приложение B, нормализация, терпимое чтение (ADR 0008 §4).
import assert from 'node:assert/strict';
import { base32Encode, normalizeTotpInput, parseTotp, totpCode, totpCodeFor, TotpError, type TotpAlgorithm } from '../src/totp';

const enc = (s: string) => base32Encode(new TextEncoder().encode(s));
const seeds: Record<TotpAlgorithm, string> = {
  SHA1: '12345678901234567890',
  SHA256: '12345678901234567890123456789012',
  SHA512: '1234567890123456789012345678901234567890123456789012345678901234',
};
const times = [59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000];
const expected: Record<TotpAlgorithm, string[]> = {
  SHA1: ['94287082', '07081804', '14050471', '89005924', '69279037', '65353130'],
  SHA256: ['46119246', '68084774', '67062674', '91819424', '90698825', '77737706'],
  SHA512: ['90693936', '25091201', '99943326', '93441116', '38618901', '47863826'],
};

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const rejects = (s: string, re: RegExp) => assert.throws(() => normalizeTotpInput(s), (e: unknown) => e instanceof TotpError && re.test(e.message));

for (const alg of Object.keys(seeds) as TotpAlgorithm[]) {
  test(`RFC 6238 appendix B ${alg}`, () => {
    const uri = `otpauth://totp/x?secret=${enc(seeds[alg])}&algorithm=${alg}&digits=8`;
    times.forEach((t, i) => assert.equal(totpCode(uri, t * 1000)!.code, expected[alg][i]));
  });
}

test('defaults: 6 digits, 30 s, SHA1; seconds remaining', () => {
  const r = parseTotp(`otpauth://totp/x?secret=${enc(seeds.SHA1)}`);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual([r.params.digits, r.params.period, r.params.algorithm], [6, 30, 'SHA1']);
  const c = totpCodeFor(r.params, 59_000);
  assert.equal(c.code, '287082');
  assert.equal(c.secondsRemaining, 1);
  assert.equal(totpCodeFor(r.params, 60_000).secondsRemaining, 30);
});

test('normalization: bare secret, lowercase, spaces, padding', () => {
  const want = `otpauth://totp/Sanduq?secret=${enc(seeds.SHA1)}`;
  const s = enc(seeds.SHA1);
  assert.equal(normalizeTotpInput(s), want);
  assert.equal(normalizeTotpInput(` ${s.toLowerCase().replace(/(.{4})/g, '$1 ')}== `), want);
  assert.equal(normalizeTotpInput(''), '');
  assert.equal(normalizeTotpInput('   '), '');
});

test('normalization: uri keeps label/issuer, drops defaults, is idempotent', () => {
  const s = enc(seeds.SHA1);
  const n = normalizeTotpInput(`OTPAUTH://TOTP/Acme:bob%40x.com?secret=${s.toLowerCase()}&issuer=Acme&algorithm=sha1&digits=6&period=30`);
  assert.equal(n, `otpauth://totp/${encodeURIComponent('Acme:bob@x.com')}?secret=${s}&issuer=Acme`);
  assert.equal(normalizeTotpInput(n), n);
  const m = normalizeTotpInput(`otpauth://totp/x?secret=${s}&algorithm=SHA512&digits=8&period=60`);
  assert.ok(m.endsWith('&algorithm=SHA512&digits=8&period=60'));
  assert.equal(normalizeTotpInput(m), m);
});

test('bounds', () => {
  const s = enc(seeds.SHA1);
  for (const [d, p] of [[6, 1], [8, 300], [7, 30]]) normalizeTotpInput(`otpauth://totp/x?secret=${s}&digits=${d}&period=${p}`);
  for (const q of ['digits=5', 'digits=9', 'period=0', 'period=301', 'period=abc', 'digits=-1', 'algorithm=MD5'])
    rejects(`otpauth://totp/x?secret=${s}&${q}`, /TOTP/);
});

test('rejects HOTP, Steam, bad base32, missing secret', () => {
  const s = enc(seeds.SHA1);
  rejects(`otpauth://hotp/x?secret=${s}&counter=1`, /HOTP/);
  rejects(`otpauth://totp/x?secret=${s}&encoder=steam`, /Steam/);
  rejects('steam://' + s, /TOTP/);
  rejects('0189!!', /base32/);
  rejects('otpauth://totp/x?issuer=a', /base32/);
  rejects('otpauth://totp/x?secret=', /base32/);
});

test('tolerant read: garbage does not throw and is not a result', () => {
  for (const g of ['', 'garbage', 'otpauth://hotp/x?secret=ABC', 'otpauth://totp/x?secret=1&digits=99', '\u0000\ud800'])
    assert.equal(parseTotp(g).ok, false);
  assert.equal(totpCode('garbage'), null);
});

test('errors do not leak the secret', () => {
  try { normalizeTotpInput('SECRETVALUE1!'); assert.fail('no throw'); }
  catch (e) { assert.ok(!(e as Error).message.includes('SECRETVALUE1')); }
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}: ${(e as Error).message}`); }
}
console.log(`TOTP: ${tests.length - failed}/${tests.length} passed`);
if (failed) process.exit(1);
