import { type KdfParams } from '../../../packages/core/src/sanduq';
import { createVaultStore, type VaultStoreDeps } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { unlockWithBiometric } from '../src/services/biometricFlow';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const GOOD = 'correct horse battery staple';

async function lockedWithKey() {
  const sodium = await testSodium();
  const deps: VaultStoreDeps = {
    sodium: async () => sodium, files: new LocalVaultStore(new MemFs()), kdf: FAST_KDF, yieldToUi: async () => undefined,
  };
  const store = createVaultStore(deps);
  await store.getState().createVault(GOOD, GOOD, true);
  const key = store.getState().exportVaultKey()!;
  const keyId = store.getState().vault!.keyId;
  store.getState().lock();
  return { deps, store, sodium, key, keyId };
}

describe('биометрическая разблокировка ключом', () => {
  test('ключ открывает хранилище, буфер ключа затирается, мастер-пароль не «вводился»', async () => {
    const { deps, store, key, keyId } = await lockedWithKey();
    const entered = jest.fn();
    deps.onMasterPasswordEntered = entered;
    expect(store.getState().exportVaultKey()).toBeNull();
    expect(await store.getState().unlockWithKey(key, keyId)).toEqual({ ok: true });
    expect(store.getState().vault).not.toBeNull();
    expect(key.every((b) => b === 0)).toBe(true);
    expect(entered).not.toHaveBeenCalled();
  });

  test('мастер-пароль сообщает onMasterPasswordEntered', async () => {
    const { deps, store } = await lockedWithKey();
    const entered = jest.fn();
    deps.onMasterPasswordEntered = entered;
    await store.getState().unlock(GOOD);
    expect(entered).toHaveBeenCalledTimes(1);
  });

  test('чужой ключ — corrupted, хранилище закрыто, буфер затёрт', async () => {
    const { store, sodium, keyId } = await lockedWithKey();
    const bad = sodium.randombytes_buf(32);
    expect(await store.getState().unlockWithKey(bad, keyId)).toEqual({ ok: false, error: 'corrupted' });
    expect(store.getState().vault).toBeNull();
    expect(bad.every((b) => b === 0)).toBe(true);
  });
});

describe('unlockWithBiometric', () => {
  const sodium = async () => ({ memzero: (b: Uint8Array) => b.fill(0) });
  test('ключ уходит в хранилище и затирается', async () => {
    const key = new Uint8Array([1, 2, 3]);
    const unlockWithKey = jest.fn(async () => ({ ok: true as const }));
    const r = await unlockWithBiometric({ unlock: async () => ({ ok: true, key, keyId: 'k' }), disable: async () => undefined }, unlockWithKey, sodium);
    expect(r).toBe('ok');
    expect(unlockWithKey).toHaveBeenCalledWith(key, 'k');
    expect([...key]).toEqual([0, 0, 0]);
  });
  test('отказ биометрии пробрасывается без обращения к хранилищу', async () => {
    const unlockWithKey = jest.fn();
    const r = await unlockWithBiometric({ unlock: async () => ({ ok: false, reason: 'expired' }), disable: async () => undefined }, unlockWithKey, sodium);
    expect(r).toBe('expired');
    expect(unlockWithKey).not.toHaveBeenCalled();
  });
  test('хранилище не приняло ключ — failed, ключ затёрт', async () => {
    const key = new Uint8Array([9]);
    const r = await unlockWithBiometric({ unlock: async () => ({ ok: true, key, keyId: 'k' }), disable: async () => undefined }, async () => ({ ok: false, error: 'corrupted' }), sodium);
    expect(r).toBe('failed');
    expect(key[0]).toBe(0);
  });
});
