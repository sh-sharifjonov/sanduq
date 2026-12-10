import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { createVaultStore, type VaultStoreDeps } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const GOOD = 'correct horse battery staple';

async function setup() {
  const fs = new MemFs();
  const files = new LocalVaultStore(fs);
  const sodium = await testSodium();
  const yieldToUi = jest.fn(async () => undefined);
  const deps: VaultStoreDeps = { sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi };
  return { fs, files, deps, store: createVaultStore(deps), sodium, yieldToUi };
}

describe('создание хранилища', () => {
  test('короткий пароль (< 12) отклоняется, файл не создаётся, Argon2 не запускается', async () => {
    const { store, files, yieldToUi } = await setup();
    const r = await store.getState().createVault('short-pass1', 'short-pass1', true);
    expect(r).toEqual({ ok: false, error: 'tooShort' });
    expect(await files.exists()).toBe(false);
    expect(yieldToUi).not.toHaveBeenCalled();
  });

  test('ровно 12 символов проходит', async () => {
    const { store } = await setup();
    expect(await store.getState().createVault('abcdefghijkl', 'abcdefghijkl', true)).toEqual({ ok: true });
  });

  test('несовпадение паролей', async () => {
    const { store, files } = await setup();
    expect(await store.getState().createVault(GOOD, GOOD + 'x', true)).toEqual({ ok: false, error: 'mismatch' });
    expect(await files.exists()).toBe(false);
  });

  test('без подтверждения «пароль не восстановить»', async () => {
    const { store } = await setup();
    expect(await store.getState().createVault(GOOD, GOOD, false)).toEqual({ ok: false, error: 'notConfirmed' });
  });

  test('успех: файл записан, vault в памяти и открывается тем же паролем', async () => {
    const { store, files, sodium } = await setup();
    expect(await store.getState().createVault(GOOD, GOOD, true)).toEqual({ ok: true });
    expect(store.getState().vault).not.toBeNull();
    expect(store.getState().busy).toBe(false);
    const json = (await files.read())!;
    expect(JSON.parse(json).format).toBe('sanduq');
    expect(Vault.open(sodium, json, GOOD).entriesList).toEqual([]);
    expect(json).not.toContain(GOOD);
  });

  test('существующее хранилище не перезаписывается', async () => {
    const { store, files } = await setup();
    await files.write('{"keep":"me"}');
    expect(await store.getState().createVault(GOOD, GOOD, true)).toEqual({ ok: false, error: 'alreadyExists' });
    expect(await files.read()).toBe('{"keep":"me"}');
  });

  test('ошибка записи → failed, vault не выставляется', async () => {
    const { store, fs } = await setup();
    fs.failWrite = true;
    expect(await store.getState().createVault(GOOD, GOOD, true)).toEqual({ ok: false, error: 'failed' });
    expect(store.getState().vault).toBeNull();
    expect(store.getState().busy).toBe(false);
  });
});

describe('unlock', () => {
  test('успех', async () => {
    const { store, sodium, files } = await setup();
    await files.write(Vault.create(sodium, GOOD, FAST_KDF).save());
    expect(await store.getState().unlock(GOOD)).toEqual({ ok: true });
    expect(store.getState().vault?.isLocked).toBe(false);
  });

  test('неверный пароль: vault остаётся null', async () => {
    const { store, sodium, files } = await setup();
    await files.write(Vault.create(sodium, GOOD, FAST_KDF).save());
    expect(await store.getState().unlock('wrong password!')).toEqual({ ok: false, error: 'wrongPassword' });
    expect(store.getState().vault).toBeNull();
    expect(store.getState().busy).toBe(false);
  });

  test('нет файла', async () => {
    const { store } = await setup();
    expect(await store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'noVault' });
  });

  test('повреждённый файл', async () => {
    const { store, files } = await setup();
    await files.write('{"format":"other"}');
    expect(await store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'corrupted' });
  });

  test('пока идёт проверка, повторный вызов игнорируется', async () => {
    const { store, sodium, files, deps } = await setup();
    await files.write(Vault.create(sodium, GOOD, FAST_KDF).save());
    let release!: () => void;
    deps.yieldToUi = () => new Promise<void>((r) => { release = r; });
    const s2 = createVaultStore(deps);
    const first = s2.getState().unlock(GOOD);
    expect(s2.getState().busy).toBe(true);
    expect(await s2.getState().unlock(GOOD)).toEqual({ ok: false, error: 'busy' });
    release();
    expect(await first).toEqual({ ok: true });
    void store;
  });

  test('lock обнуляет vault', async () => {
    const { store, sodium, files } = await setup();
    await files.write(Vault.create(sodium, GOOD, FAST_KDF).save());
    await store.getState().unlock(GOOD);
    const v = store.getState().vault!;
    store.getState().lock();
    expect(store.getState().vault).toBeNull();
    expect(v.isLocked).toBe(true);
  });
});
