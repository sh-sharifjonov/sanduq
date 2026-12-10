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
  phone.changePassword('пароль-2');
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
  desktop.changePassword('пароль-2');
  phone.add({ title: 'Wi-Fi' });
  assert.equal(desktop.tryMergeFrom(phone.save()), 'merged');
  const merged = desktop.save();
  assert.throws(() => Vault.open(s, merged, PW), WrongPasswordError);
  assert.equal(Vault.open(s, merged, 'пароль-2').entriesList.length, 2);
});

test('after mergeFrom with password: own old header still merges without password', () => {
  const { desktop, phone } = twoDevices();
  const stale = desktop.save();
  phone.changePassword('пароль-2');
  desktop.mergeFrom(phone.save(), 'пароль-2');
  assert.equal(desktop.tryMergeFrom(stale), 'merged');
  Vault.open(s, desktop.save(), 'пароль-2');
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

test('unknown envelope fields (not covered by AEAD) are not adopted or re-saved', () => {
  const { desktop, phone } = twoDevices();
  const env = JSON.parse(phone.save());
  env.injected = 'top-level-marker';
  env.kdf.injected = 'kdf-marker';
  env.data.injected = 'data-marker';
  const tampered = JSON.stringify(env);
  const hasMarker = (json: string) => /injected|marker/.test(json);

  const opened = Vault.open(s, tampered, PW);
  assert.equal(opened.entriesList.length, 1);
  assert.ok(!hasMarker(opened.save()));

  assert.equal(desktop.tryMergeFrom(tampered), 'merged');
  assert.ok(!hasMarker(desktop.save()));
  desktop.mergeFrom(tampered, PW);
  assert.ok(!hasMarker(desktop.save()));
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
