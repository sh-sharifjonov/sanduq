// Vault.tryMergeFrom — слияние без пароля (ARCHITECTURE.md §2, SYNC.md). Те же случаи, что TryMergeTests в C#.
//   npm test
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, VaultFormatError, WrongPasswordError, type Sodium } from '../src/sanduq';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'пароль-1';
const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
let s: Sodium;

function twoDevices() {
  const clock = { t: 1000 };
  const now = () => clock.t;
  const desktop = Vault.create(s, PW, FAST_KDF, now);
  desktop.add({ title: 'Mail' });
  const phone = Vault.open(s, desktop.save(), PW, now);
  clock.t = 2000;
  return { desktop, phone };
}

test('same header: merges without password, entries and folders', () => {
  const { desktop, phone } = twoDevices();
  const f = phone.addFolder('Работа');
  phone.add({ title: 'Wi-Fi', folderId: f.id });
  desktop.add({ title: 'Server' });
  assert.equal(desktop.tryMergeFrom(phone.save()), 'merged');
  assert.deepEqual(desktop.entriesList.map(e => e.title).sort(), ['Mail', 'Server', 'Wi-Fi']);
  assert.deepEqual(desktop.foldersList.map(x => x.name), ['Работа']);
  assert.equal(Vault.open(s, desktop.save(), PW).entriesList.length, 3);
});

test('password changed elsewhere: nothing changes, then mergeFrom with password', () => {
  const { desktop, phone } = twoDevices();
  phone.add({ title: 'Wi-Fi' });
  phone.rotate('пароль-2', null);
  const phoneJson = phone.save();
  const before = desktop.allEntries;
  assert.equal(desktop.tryMergeFrom(phoneJson), 'passwordChangedElsewhere');
  assert.deepEqual(desktop.allEntries, before);
  Vault.open(s, desktop.save(), PW);
  desktop.mergeFrom(phoneJson, 'пароль-2');
  assert.equal(desktop.entriesList.length, 2);
  assert.throws(() => Vault.open(s, desktop.save(), PW), WrongPasswordError);
});

test('password changed here: remote with old header merges, new password kept', () => {
  const { desktop, phone } = twoDevices();
  desktop.rotate('пароль-2', null);
  phone.add({ title: 'Wi-Fi' });
  assert.equal(desktop.tryMergeFrom(phone.save()), 'merged');
  const merged = desktop.save();
  assert.throws(() => Vault.open(s, merged, PW), WrongPasswordError);
  assert.equal(Vault.open(s, merged, 'пароль-2').entriesList.length, 2);
});

test('after mergeFrom with password: own old header still merges without password', () => {
  const { desktop, phone } = twoDevices();
  const stale = desktop.save();
  phone.rotate('пароль-2', null);
  desktop.mergeFrom(phone.save(), 'пароль-2');
  assert.equal(desktop.tryMergeFrom(stale), 'merged');
  Vault.open(s, desktop.save(), 'пароль-2');
});

test('sameContent: re-encrypted file is the same, any change of data or envelope is not', () => {
  const { desktop, phone } = twoDevices();
  const base = desktop.save();
  assert.notEqual(desktop.save(), base);
  assert.equal(desktop.sameContent(desktop.save(), base), true);
  assert.equal(phone.tryMergeFrom(base), 'merged');
  assert.equal(phone.sameContent(phone.save(), base), true);

  const id = desktop.entriesList[0]!.id;
  const changes: ((v: Vault) => void)[] = [
    v => v.update({ ...v.find(id)!, notes: 'x' }),
    v => v.update({ ...v.find(id)!, backupCodes: [{ code: '1', used: false }] }),
    v => v.delete(id),
    v => v.addFolder('Работа'),
    v => v.rotate(PW, null),
  ];
  for (const change of changes) {
    const v = Vault.open(s, base, PW);
    change(v);
    assert.equal(v.sameContent(v.save(), base), false);
    assert.equal(v.sameContent(v.save(), v.save()), true);
  }
});

test('sameContent: a payload field this version does not know counts as a difference', () => {
  const { desktop } = twoDevices();
  const json = desktop.save();
  const env = JSON.parse(json), slot = env.slots[0], key = desktop.exportVaultKey();
  const aad = s.from_string(`sanduq/2/${env.vaultId}/${env.kid}/data/password/${slot.kdf.ops}/${slot.kdf.mem}/${slot.kdf.salt}/${slot.nonce}/${slot.ct}`);
  const b64 = s.base64_variants.ORIGINAL;
  const reseal = (extra: object) => {
    const nonce = s.from_base64(env.data.nonce, b64);
    const plain = JSON.parse(s.to_string(s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, s.from_base64(env.data.ct, b64), aad, nonce, key)));
    Object.assign(plain.entries[0], extra);
    const n = s.randombytes_buf(24);
    return JSON.stringify({ ...env, data: { nonce: s.to_base64(n, b64),
      ct: s.to_base64(s.crypto_aead_xchacha20poly1305_ietf_encrypt(s.from_string(JSON.stringify(plain)), aad, null, n, key), b64) } });
  };
  assert.equal(desktop.sameContent(json, reseal({})), true);
  assert.equal(desktop.sameContent(json, reseal({ future: 1 })), false);
});

test('sameContent: tampered data is not the same, an unreadable file throws', () => {
  const { desktop } = twoDevices();
  const json = desktop.save(), env = JSON.parse(json);
  const ct = s.from_base64(env.data.ct, s.base64_variants.ORIGINAL);
  ct[0] ^= 1;
  env.data.ct = s.to_base64(ct, s.base64_variants.ORIGINAL);
  assert.equal(desktop.sameContent(json, JSON.stringify(env)), false);
  assert.throws(() => desktop.sameContent(json, '{nope'), VaultFormatError);
});

test('foreign vault: passwordChangedElsewhere, mergeFrom rejects it', () => {
  const a = Vault.create(s, PW, FAST_KDF), b = Vault.create(s, PW, FAST_KDF);
  const foreign = b.save();
  assert.equal(a.tryMergeFrom(foreign), 'passwordChangedElsewhere');
  assert.throws(() => a.mergeFrom(foreign, PW), /different vault/);
});

test('tampered data with same header: throws, nothing changes', () => {
  const { desktop, phone } = twoDevices();
  phone.add({ title: 'Wi-Fi' });
  const env = JSON.parse(phone.save());
  const ct = s.from_base64(env.data.ct, s.base64_variants.ORIGINAL);
  ct[0] ^= 1;
  env.data.ct = s.to_base64(ct, s.base64_variants.ORIGINAL);
  const before = desktop.allEntries;
  assert.throws(() => desktop.tryMergeFrom(JSON.stringify(env)), VaultFormatError);
  assert.deepEqual(desktop.allEntries, before);
});

test('unknown envelope fields (not covered by AEAD) are refused (ADR 0008 §6)', () => {
  const { desktop, phone } = twoDevices();
  for (const inject of [
    (e: any) => { e.injected = 'top'; },
    (e: any) => { e.slots[0].kdf.injected = 'kdf'; },
    (e: any) => { e.data.injected = 'data'; },
  ]) {
    const env = JSON.parse(phone.save());
    inject(env);
    const tampered = JSON.stringify(env);
    assert.throws(() => Vault.open(s, tampered, PW), VaultFormatError);
    assert.throws(() => desktop.tryMergeFrom(tampered), VaultFormatError);
    assert.throws(() => desktop.mergeFrom(tampered, PW), VaultFormatError);
  }
});

test('garbage and locked vault throw', () => {
  const v = Vault.create(s, PW, FAST_KDF);
  const json = v.save();
  assert.throws(() => v.tryMergeFrom('{not json'), VaultFormatError);
  v.lock();
  assert.throws(() => v.tryMergeFrom(json), /locked/);
});

async function main() {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  let failed = 0;
  for (const [name, fn] of tests) {
    try { fn(); } catch (e) { failed++; console.error(`FAIL ${name}\n`, e); }
  }
  console.log(`tryMergeFrom: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
