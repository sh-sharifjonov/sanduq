// Открытие уже полученным vault key (биометрическая разблокировка): не меняет формат файла.
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, VaultFormatError, KEY_BYTES, type Sodium } from '../src/sanduq';

const FAST_KDF = { ops: 1, mem: 8 * 1024 * 1024 };

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;

  const v = Vault.create(s, 'pw', FAST_KDF);
  v.add({ title: 'site', password: 'p' });
  const json = v.save();
  const key = v.exportVaultKey();
  assert.equal(key.length, KEY_BYTES);

  const opened = Vault.openWithKey(s, json, key);
  assert.equal(opened.entriesList.length, 1);
  assert.equal(opened.entriesList[0].title, 'site');

  // Ключ копируется: затирание своего буфера не ломает открытый vault.
  s.memzero(key);
  assert.equal(opened.entriesList[0].title, 'site');
  const a = opened.exportVaultKey();
  const b = opened.exportVaultKey();
  assert.notEqual(a, b);                       // каждый раз новая копия
  assert.deepEqual([...a], [...b]);
  assert.notDeepEqual([...a], new Array(KEY_BYTES).fill(0));
  s.memzero(a);
  s.memzero(b);

  // Неверный ключ и неверная длина.
  assert.throws(() => Vault.openWithKey(s, json, s.randombytes_buf(KEY_BYTES)), VaultFormatError);
  assert.throws(() => Vault.openWithKey(s, json, new Uint8Array(5)), VaultFormatError);

  // Смена пароля не меняет vault key: ключ, сохранённый до неё, открывает новый файл.
  const k2 = v.exportVaultKey();
  v.changePassword('new-pw', FAST_KDF);
  const reopened = Vault.openWithKey(s, v.save(), k2);
  assert.equal(reopened.entriesList.length, 1);
  s.memzero(k2);

  // Заблокированный vault ключ не отдаёт.
  opened.lock();
  assert.throws(() => opened.exportVaultKey());

  console.log('Vault key: passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
