// Формат v2 (ADR 0008): код восстановления, ротация и keyring, строгий разбор, переход с v1, слияние по kid.
//   npm test
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import {
  Vault, VaultFormatError, WrongPasswordError, NoRecoveryCodeError, MAX_KEYRING, mergeEntries,
  generateRecoveryCode, normalizeRecoveryCode, type Sodium, type VaultEntry,
} from '../src/sanduq';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-v2';
const dir = join(__dirname, '..', '..', '..', 'test-vectors');
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;

const b64flip = (str: string) => {
  const b = s.from_base64(str, s.base64_variants.ORIGINAL);
  b[0]! ^= 1;
  return s.to_base64(b, s.base64_variants.ORIGINAL);
};
const mutate = (json: string, fn: (e: any) => void) => { const e = JSON.parse(json); fn(e); return JSON.stringify(e); };

test('recovery code: 25 Crockford chars in groups of 5; input is normalized; bad format fails before Argon2', () => {
  const code = generateRecoveryCode(s);
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){4}$/);
  assert.notEqual(generateRecoveryCode(s), code);
  assert.equal(normalizeRecoveryCode(' abcde-fghjk mnpqr-stvwx-yz0o1 '), 'ABCDEFGHJKMNPQRSTVWXYZ001');
  assert.equal(normalizeRecoveryCode('IIIII-LLLLL-OOOOO-00000-11111'), '1111111111000000000011111');
  for (const bad of ['', 'ABCDE', 'UUUUU-UUUUU-UUUUU-UUUUU-UUUUU', 'ABCDE-FGHJK-MNPQR-STVWX-YZ0011'])
    assert.throws(() => normalizeRecoveryCode(bad), RangeError, bad);
});

test('create with a code: both the password and the code open it; a wrong code does not', () => {
  const code = generateRecoveryCode(s);
  const v = Vault.create(s, PW, FAST_KDF, Date.now, code);
  v.add({ title: 'Mail', totp: 'otpauth://totp/Mail?secret=JBSWY3DPEHPK3PXP' });
  const json = v.save();
  assert.ok(v.hasRecoveryCode);
  assert.equal(Vault.open(s, json, PW).entriesList[0]!.totp, 'otpauth://totp/Mail?secret=JBSWY3DPEHPK3PXP');
  assert.equal(Vault.openWithRecoveryCode(s, json, code.toLowerCase()).entriesList.length, 1);
  assert.throws(() => Vault.openWithRecoveryCode(s, json, generateRecoveryCode(s)), WrongPasswordError);
  assert.ok(v.checkRecoveryCode(code));
  assert.ok(!v.checkRecoveryCode(generateRecoveryCode(s)));
  assert.ok(!v.checkRecoveryCode('not a code'));
});

test('no recovery slot (or a v1 file): NoRecoveryCodeError', () => {
  const json = Vault.create(s, PW, FAST_KDF).save();
  assert.throws(() => Vault.openWithRecoveryCode(s, json, generateRecoveryCode(s)), NoRecoveryCodeError);
  const v1 = readFileSync(join(dir, 'vault-from-js-empty.json'), 'utf8');
  assert.throws(() => Vault.openWithRecoveryCode(s, v1, generateRecoveryCode(s)), NoRecoveryCodeError);
});

test('rotate: new key and kid; old password and old key fail; the code is kept, replaced or removed', () => {
  const code = generateRecoveryCode(s);
  const v = Vault.create(s, PW, FAST_KDF, Date.now, code);
  v.add({ title: 'x' });
  const oldKey = v.exportVaultKey(), oldKid = v.keyId, vaultId = v.vaultId;
  v.rotate('новый', code);
  const json = v.save();
  assert.notEqual(v.keyId, oldKid);
  assert.equal(v.vaultId, vaultId);
  assert.throws(() => Vault.open(s, json, PW), WrongPasswordError);
  assert.throws(() => Vault.openWithKey(s, json, oldKey), VaultFormatError);
  assert.equal(Vault.openWithRecoveryCode(s, json, code).entriesList.length, 1);
  assert.equal(JSON.parse(json).keyring[0].kid, oldKid);
  v.rotate('новый', null);
  assert.ok(!v.hasRecoveryCode);
  assert.throws(() => Vault.openWithRecoveryCode(s, v.save(), code), NoRecoveryCodeError);
  s.memzero(oldKey);
});

test(`keyring keeps at most ${MAX_KEYRING} previous keys, newest first`, () => {
  const v = Vault.create(s, PW, FAST_KDF);
  const kids: string[] = [];
  for (let i = 0; i < MAX_KEYRING + 2; i++) { kids.unshift(v.keyId); v.rotate(PW, null); }
  const env = JSON.parse(v.save());
  assert.equal(env.keyring.length, MAX_KEYRING);
  assert.deepEqual(env.keyring.map((k: { kid: string }) => k.kid), kids.slice(0, MAX_KEYRING));
  assert.equal(Vault.open(s, v.save(), PW).keyId, v.keyId);
});

test('strict parse: unknown field, slot type, extra slot, duplicate kid, oversized keyring → VaultFormatError', () => {
  const v = Vault.create(s, PW, FAST_KDF);
  v.rotate(PW, null);
  const json = v.save();
  const kid = JSON.parse(json).kid;
  for (const [what, fn] of [
    ['unknown top-level field', (e: any) => { e.extra = 1; }],
    ['unknown slot field', (e: any) => { e.slots[0].hint = 'x'; }],
    ['slot type', (e: any) => { e.slots[0].type = 'recovery'; }],
    ['extra slot', (e: any) => { e.slots.push(e.slots[0], e.slots[0]); }],
    ['keyring kid = current kid', (e: any) => { e.keyring[0].kid = kid; }],
    ['duplicate keyring kid', (e: any) => { e.keyring.push(e.keyring[0]); }],
    ['keyring too long', (e: any) => { e.keyring = Array.from({ length: MAX_KEYRING + 1 }, () => e.keyring[0]); }],
    ['version 3 over schema 2', (e: any) => { e.version = 3; }],
    ['version 4 over schema 2', (e: any) => { e.version = 4; }],
    ['version 5', (e: any) => { e.version = 5; }],
    ['bad id length', (e: any) => { e.vaultId = 'AAAA'; }],
  ] as const) assert.throws(() => Vault.open(s, mutate(json, fn), PW), VaultFormatError, what);
});

test('data AAD covers the whole envelope: a damaged recovery slot or a dropped keyring entry → file does not open', () => {
  const v = Vault.create(s, PW, FAST_KDF, Date.now, generateRecoveryCode(s));
  v.rotate(PW, generateRecoveryCode(s));
  const json = v.save();
  assert.throws(() => Vault.open(s, mutate(json, (e) => { e.slots[1].ct = b64flip(e.slots[1].ct); }), PW), VaultFormatError);
  assert.throws(() => Vault.open(s, mutate(json, (e) => { e.slots.pop(); }), PW), VaultFormatError);
  assert.throws(() => Vault.open(s, mutate(json, (e) => { e.keyring = []; }), PW), VaultFormatError);
});

test('v1 → v2: same password and key, new ids, saved as v2; openWithKey needs v2', () => {
  const v1 = readFileSync(join(dir, 'vault-from-js.json'), 'utf8');
  const exp = JSON.parse(readFileSync(join(dir, 'vault-from-js.expected.json'), 'utf8'));
  const v = Vault.open(s, v1, exp.password);
  const key = v.exportVaultKey();
  assert.throws(() => Vault.openWithKey(s, v1, key), VaultFormatError);
  const v2 = v.save();
  const env = JSON.parse(v2);
  assert.deepEqual([env.version, env.slots.length, env.keyring.length], [2, 1, 0]);
  assert.equal(Vault.openWithKey(s, v2, key).entriesList.length, v.entriesList.length);
  assert.equal(Vault.open(s, v2, exp.password).allEntries.length, v.allEntries.length);
  s.memzero(key);
});

test('two devices migrate v1 → v2 at once: same key under different kids merges and converges on the larger kid', () => {
  const v1 = readFileSync(join(dir, 'vault-from-js-empty.json'), 'utf8');
  const pw = JSON.parse(readFileSync(join(dir, 'vault-from-js-empty.expected.json'), 'utf8')).password;
  const a = Vault.open(s, v1, pw), b = Vault.open(s, v1, pw);
  assert.notEqual(a.keyId, b.keyId);
  a.add({ title: 'A' });
  b.add({ title: 'B' });
  assert.equal(a.tryMergeFrom(b.save()), 'merged');
  assert.equal(b.tryMergeFrom(a.save()), 'merged');
  assert.equal(a.keyId, b.keyId);
  assert.deepEqual(a.entriesList.map(e => e.title).sort(), ['A', 'B']);
  assert.deepEqual(b.entriesList.map(e => e.title).sort(), ['A', 'B']);
});

test('lineage: a device two rotations behind accepts them with the new password; its stale file merges without one', () => {
  const desktop = Vault.create(s, PW, FAST_KDF);
  desktop.add({ title: 'Mail' });
  const phone = Vault.open(s, desktop.save(), PW);
  const stale = phone.save();
  desktop.rotate('p2', null);
  desktop.rotate('p3', null);
  desktop.add({ title: 'Bank' });
  const remote = desktop.save();
  assert.equal(phone.tryMergeFrom(remote), 'passwordChangedElsewhere');
  phone.mergeFrom(remote, 'p3');
  assert.equal(phone.keyId, desktop.keyId);
  assert.deepEqual(phone.entriesList.map(e => e.title).sort(), ['Bank', 'Mail']);
  assert.equal(desktop.tryMergeFrom(stale), 'merged');
  assert.equal(phone.tryMergeFrom(desktop.save()), 'merged');
});

test('concurrent v1 → v2 migration, then a rotation before they converged: the other device accepts it', () => {
  const v1 = readFileSync(join(dir, 'vault-from-js-empty.json'), 'utf8');
  const pw = JSON.parse(readFileSync(join(dir, 'vault-from-js-empty.expected.json'), 'utf8')).password;
  const a = Vault.open(s, v1, pw), b = Vault.open(s, v1, pw); // same key, different kids
  a.rotate('новый', null); // a's keyring holds its own migration kid, not b's
  const remote = a.save();
  assert.equal(b.tryMergeFrom(remote), 'passwordChangedElsewhere');
  b.mergeFrom(remote, 'новый'); // lineage = our key in the remote keyring, whatever its kid
  assert.equal(b.keyId, a.keyId);
});

test('another vault with the same password is not adopted', () => {
  const a = Vault.create(s, PW, FAST_KDF), b = Vault.create(s, PW, FAST_KDF);
  b.rotate(PW, null);
  assert.equal(a.tryMergeFrom(b.save()), 'passwordChangedElsewhere');
  assert.throws(() => a.mergeFrom(b.save(), PW), /different vault/);
});

test('schema 2 tie key includes totp: merge stays commutative when only totp differs', () => {
  const e: VaultEntry = { id: 'e', title: 't', username: '', password: '', url: '', folderId: '', notes: '', totp: 'otpauth://totp/a?secret=AA', backupCodes: [], icon: '', iconFetchedAt: 0, createdAt: 1, updatedAt: 5, deleted: false };
  const f = { ...e, totp: 'otpauth://totp/b?secret=BB' };
  assert.deepEqual(mergeEntries([e], [f]), mergeEntries([f], [e]));
});

test('create: the fresh vault key is zeroed when creation fails (bad KDF, bad code)', () => {
  const keys: Uint8Array[] = [];
  const spy = { ...s, randombytes_buf: (n: number) => { const b = s.randombytes_buf(n); if (n === 32) keys.push(b); return b; } } as Sodium;
  assert.throws(() => Vault.create(spy, PW, { ops: 0, mem: 1 }), VaultFormatError);
  assert.throws(() => Vault.create(spy, PW, FAST_KDF, Date.now, 'bad'), RangeError);
  assert.equal(keys.length, 2);
  for (const k of keys) assert.ok(k.every(x => x === 0));
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`Format v2: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
