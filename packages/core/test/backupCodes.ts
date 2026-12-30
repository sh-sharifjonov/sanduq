// Резервные коды (ADR 0012): разбор вставленного текста, version 3 только с кодами, слияние, удаление, поиск.
//   npm test
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, VaultFormatError, mergeEntries, type Sodium } from '../src/sanduq';
import { backupCodesText, editBackupCodes, parseBackupCodes, toggleBackupCode } from '../src/backupCodes';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-1';
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;
const versionOf = (json: string) => JSON.parse(json).version as number;
const codes = [{ code: '1234 5678', used: false }, { code: 'a1b2c-3d4e5', used: false }];

test('parse: lists of real services; parsing the result again changes nothing', () => {
  const google = 'SAVE YOUR BACKUP CODES\r\nKeep these backup codes somewhere safe but accessible.\r\n\r\n'
    + '1. 1234 5678\t\t 6. 6789 0123\r\n2. 2345 6789\t\t 7. 7890 1234\r\n\r\n(octo.cat@gmail.com)\r\n\r\n'
    + '* You can only use each backup code once.\r\n* Need more? Visit https://g.co/2sv\r\n* These codes were generated on: Nov 3, 2026.\r\n';
  for (const [text, want] of [
    [google, ['1234 5678', '6789 0123', '2345 6789', '7890 1234']],
    ['a1b2c-3d4e5\nf6a7b-8c9d0\n', ['a1b2c-3d4e5', 'f6a7b-8c9d0']],
    ['a1b2c-3d4e5 f6a7b-8c9d0', ['a1b2c-3d4e5', 'f6a7b-8c9d0']],
    ['Резервные коды:\n* abcd-efgh\n* ijkl-mnop', ['abcd-efgh', 'ijkl-mnop']],
    ['123456, 234567; 345678', ['123456', '234567', '345678']],
    ['1234\u00a05678 2345\u00a06789', ['1234 5678', '2345 6789']],
    ['0a1b2c3d4e5f6071\n8293a4b5c6d7e8f9\n1234567890123456\nabcdefabcdefabcd\n', ['0a1b2c3d4e5f6071', '8293a4b5c6d7e8f9', '1234567890123456', 'abcdefabcdefabcd']],
    ['ABCD EF12 GH34 JKLM', ['ABCD EF12 GH34 JKLM']],
    ['abcdefgh ijklmnop', ['abcdefgh', 'ijklmnop']],
    ['12345678\n12345678', ['12345678']],
    [' \n\t', []],
  ] as const) {
    assert.deepEqual(parseBackupCodes(text), want, text);
    assert.deepEqual(parseBackupCodes(want.join('\n')), want, 'idempotent');
  }
});

test('editing the text keeps the used marks of the codes that stay', () => {
  const old = toggleBackupCode(codes, '1234 5678');
  assert.deepEqual(old.map(c => c.used), [true, false]);
  assert.deepEqual(editBackupCodes(backupCodesText(old) + '\nnew-code-1', old),
    [{ code: '1234 5678', used: true }, { code: 'a1b2c-3d4e5', used: false }, { code: 'new-code-1', used: false }]);
  assert.deepEqual(editBackupCodes('', old), []);
});

test('version 3 is written only while some entry has codes; the envelope version cannot be swapped', () => {
  const v = Vault.create(s, PW, FAST_KDF);
  const id = v.add({ title: 'A' }).id;
  assert.equal(versionOf(v.save()), 2);
  v.update({ ...v.find(id)!, backupCodes: codes });
  const v3 = v.save();
  assert.equal(versionOf(v3), 3);
  assert.deepEqual(Vault.open(s, v3, PW).find(id)!.backupCodes, codes);
  assert.throws(() => Vault.open(s, v3.replace('"version": 3', '"version": 2'), PW), VaultFormatError);
  assert.deepEqual(v.search('1234'), [], 'codes are not searched');
  v.delete(id);
  assert.deepEqual(v.allEntries[0]!.backupCodes, []);
  assert.equal(versionOf(v.save()), 2, 'nothing to lose any more');
});

test('sync: a v2 device takes codes from a v3 file and back, also across a password change', () => {
  let t = 1000;
  const a = Vault.create(s, PW, FAST_KDF, () => t++);
  const id = a.add({ title: 'A' }).id;
  const b = Vault.open(s, a.save(), PW, () => t++);
  a.update({ ...a.find(id)!, backupCodes: codes });
  assert.equal(b.tryMergeFrom(a.save()), 'merged');
  b.update({ ...b.find(id)!, backupCodes: toggleBackupCode(b.find(id)!.backupCodes, 'a1b2c-3d4e5') });
  b.rotate('пароль-2', null);
  a.mergeFrom(b.save(), 'пароль-2');
  assert.deepEqual(a.find(id)!.backupCodes.map(c => c.used), [false, true]);
  assert.equal(versionOf(a.save()), 3);
});

test('merge: versions that differ only in codes give the same winner on both devices', () => {
  const v = Vault.create(s, PW, FAST_KDF, () => 1000);
  const plain = v.add({ title: 'A' }), one = { ...plain, backupCodes: codes }, two = { ...plain, backupCodes: toggleBackupCode(codes, '1234 5678') };
  for (const [x, y] of [[plain, one], [one, two]] as const) {
    assert.deepEqual(mergeEntries([x], [y]), [y]);
    assert.deepEqual(mergeEntries([y], [x]), [y]);
  }
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Backup codes: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
