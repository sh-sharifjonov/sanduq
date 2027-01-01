// QR-коды 2FA: экспорт Google Authenticator, несколько частей, перенос в записи (ADR 0016).
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { addExportPart, applyOtpImport, isGoogleAccount, missingParts, OtpImportError, planOtpImport, readOtpQr, type OtpAccount, type OtpExportPart } from '../src/otpImport';
import { Vault } from '../src/sanduq';
import { base32Encode, parseTotp, totpCode } from '../src/totp';

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const rejects = (text: string, re: RegExp) => assert.throws(() => readOtpQr(text), (e: unknown) => e instanceof OtpImportError && re.test(e.message));

// Кодировщик protobuf для тестов: независим от разбора.
const varint = (n: number): number[] => (n < 0x80 ? [n] : [(n % 0x80) | 0x80, ...varint(Math.floor(n / 0x80))]);
const num = (no: number, v: number) => [...varint(no * 8), ...varint(v)];
const bytes = (no: number, b: ArrayLike<number>) => [...varint(no * 8 + 2), ...varint(b.length), ...Array.from(b)];
const text = (no: number, s: string) => bytes(no, Buffer.from(s, 'utf8'));
const uri = (body: number[]) => `otpauth-migration://offline?data=${encodeURIComponent(Buffer.from(body).toString('base64'))}`;
const SECRET = Buffer.from('12345678901234567890');
const account = (name: string, issuer: string, ...more: number[][]) => bytes(1, [...bytes(1, SECRET), ...text(2, name), ...text(3, issuer), ...more.flat()]);
const part = (body: number[]): OtpExportPart => {
  const r = readOtpQr(uri(body));
  assert.equal(r.kind, 'export');
  return (r as { part: OtpExportPart }).part;
};

test('known Google Authenticator export', () => {
  const r = readOtpQr('otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZTAC');
  assert.deepEqual(r, { kind: 'export', part: { id: 0, index: 0, count: 1, skipped: [], accounts: [
    { issuer: 'Example', name: 'alice@google.com', totp: 'otpauth://totp/Example%3Aalice%40google.com?secret=JBSWY3DPEHPK3PXP&issuer=Example' }] } });
});

test('codes match RFC 6238; algorithm, 8 digits, non-ASCII names', () => {
  const p = part([...account('Почта:я@пример.рф', 'Почта', num(4, 1), num(5, 2), num(6, 2)), ...num(2, 1), ...num(3, 1), ...num(4, 0), ...num(5, 2 ** 31 - 1)]);
  assert.deepEqual([p.accounts[0]!.issuer, p.accounts[0]!.name, p.id], ['Почта', 'я@пример.рф', 2 ** 31 - 1]);
  assert.equal(totpCode(p.accounts[0]!.totp, 59_000)!.code, '94287082');
  const s = parseTotp(part(account('x', 'y', num(4, 2), num(5, 1), num(6, 2))).accounts[0]!.totp);
  assert.deepEqual(s.ok && [s.params.algorithm, s.params.digits, base32Encode(s.params.secret)], ['SHA256', 6, base32Encode(SECRET)]);
});

test('counters, MD5 and empty keys are reported, not imported', () => {
  const p = part([...account('a', 'A', num(6, 1), num(7, 5)), ...account('b', 'B', num(4, 4), num(6, 2)), ...bytes(1, text(2, 'c')), ...account('d', 'D', num(6, 2))]);
  assert.deepEqual(p.skipped, [{ issuer: 'A', name: 'a', reason: 'hotp' }, { issuer: 'B', name: 'b', reason: 'unsupported' }, { issuer: '', name: 'c', reason: 'unsupported' }]);
  assert.deepEqual(p.accounts.map((a) => a.name), ['d']);
});

test('site QR code', () => {
  assert.deepEqual(readOtpQr(' otpauth://totp/GitHub:me?secret=jbswy3dpehpk3pxp&issuer=GitHub '), { kind: 'account',
    account: { issuer: 'GitHub', name: 'me', totp: 'otpauth://totp/GitHub%3Ame?secret=JBSWY3DPEHPK3PXP&issuer=GitHub' } });
  const plain = readOtpQr('otpauth://totp/corp:team:me?secret=JBSWY3DPEHPK3PXP&issuer=Other');
  assert.deepEqual(plain.kind === 'account' && [plain.account.issuer, plain.account.name], ['Other', 'corp:team:me']);
});

test('broken and foreign QR codes: a clear error without the secret', () => {
  rejects('https://example.com', /не QR-код/);
  rejects(`otpauth-migration://offline?data=${'A'.repeat(9000)}`, /не QR-код/);
  rejects('otpauth-migration://offline', /повреждён/);
  rejects('otpauth-migration://offline?data=%E0%A4%A', /повреждён/);
  rejects('otpauth-migration://offline?data=****', /повреждён/);
  rejects(uri(num(2, 1)), /нет аккаунтов/);
  rejects(uri([...account('a', 'A'), ...num(3, 2), ...num(4, 2)]), /повреждён/);
  rejects(uri([...account('a', 'A'), ...num(3, 1e6)]), /повреждён/);
  rejects(uri(Array(11).fill(0xff)), /повреждён/);
  const whole = account('a', 'A');
  for (let n = 1; n < whole.length; n++) rejects(uri(whole.slice(0, n)), /повреждён/);
  assert.throws(() => readOtpQr('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP'), (e: unknown) => e instanceof OtpImportError && !e.message.includes('JBSW'));
});

test('several QR codes: any order, repeats, another export', () => {
  const p = (i: number, id = 7) => part([...account(`a${i}`, 'A'), ...num(3, 3), ...num(4, i), ...num(5, id)]);
  let have = addExportPart([], p(2));
  assert.deepEqual(missingParts(have), [1, 2]);
  have = addExportPart(addExportPart(have, p(0)), p(0));
  assert.deepEqual(missingParts(have), [2]);
  assert.throws(() => addExportPart(have, p(1, 8)), OtpImportError);
  have = addExportPart(have, p(1));
  assert.deepEqual([missingParts(have), have.flatMap((x) => x.accounts.map((a) => a.name))], [[], ['a0', 'a1', 'a2']]);
  assert.deepEqual(missingParts([]), []);
});

const KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const key = (n: number) => `otpauth://totp/x?secret=${base32Encode(new Uint8Array(20).fill(n))}`;
const acc = (issuer: string, name: string, n: number): OtpAccount => ({ issuer, name, totp: key(n) });

test('plan: suggests only an unambiguous entry without a code', () => {
  const v = Vault.create(_sodium, 'pw', KDF);
  const mine = v.add({ title: 'Код', username: 'Me', url: 'https://github.com/login' });
  v.add({ title: 'Код 2', username: 'work', url: 'https://github.com' });
  const bank = v.add({ title: 'Мой банк' });
  v.add({ title: 'Evil', username: 'me', url: 'https://github.com.evil.example' });
  const has = v.add({ title: 'Mail', username: 'me', totp: key(9) });
  const plan = (...a: OtpAccount[]) => planOtpImport(v.entriesList, a).map((i) => [i.duplicateOf, i.suggestedEntryId]);
  assert.deepEqual(plan(acc('GitHub', 'me', 1)), [[null, mine.id]]);
  assert.deepEqual(plan(acc('GitHub', 'other', 1)), [[null, null]]);
  assert.deepEqual(plan(acc('GitHub', '', 1)), [[null, null]]);             // две записи: выбирает человек
  assert.deepEqual(plan(acc('мой-банк', 'x', 1)), [[null, bank.id]]);
  assert.deepEqual(plan(acc('Mail', 'me', 1)), [[null, null]]);              // там уже другой код
  assert.deepEqual(plan(acc('', 'me', 1)), [[null, null]]);
  assert.deepEqual(plan(acc('com', 'me', 1)), [[null, null]]);
  assert.deepEqual(plan({ ...acc('Other', 'z', 9), totp: `${key(9)}&issuer=Other` }), [[has.id, null]]);
  assert.deepEqual(plan(acc('GitHub', 'me', 1), acc('GitHub', 'me', 2), acc('GitHub', 'me', 1)), [[null, mine.id], [null, null], ['', null]]);
});

test('apply: adds to the entry, creates a new one, never replaces a code', () => {
  const v = Vault.create(_sodium, 'pw', KDF);
  const e = v.add({ title: 'GitHub', username: 'me', password: 'p', notes: 'n' });
  const gone = v.add({ title: 'Gone' });
  v.delete(gone.id);
  const r = applyOtpImport(v, [
    { account: acc('GitHub', 'me', 1), entryId: e.id }, { account: acc('GitHub', 'me', 2), entryId: e.id },
    { account: acc('A', '', 3), entryId: gone.id }, { account: acc('Steam', 'me', 4), entryId: null }, { account: acc('', '', 5), entryId: null }]);
  assert.deepEqual([r.attached, r.created, r.notApplied.length], [1, 2, 2]);
  const now = v.find(e.id)!;
  assert.deepEqual([now.totp, now.password, now.notes], [key(1), 'p', 'n']);
  assert.deepEqual(v.entriesList.map((x) => x.title).sort(), ['GitHub', 'Steam', 'Код 2FA']);
});

test('the Google account itself is recognised', () => {
  assert.equal(isGoogleAccount(acc('Google', 'me@gmail.com', 1)), true);
  assert.equal(isGoogleAccount(acc('GitHub', 'me@gmail.com', 1)), false);
});

void (async () => {
  await _sodium.ready;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}`, e); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  if (failed > 0) process.exit(1);
})();
