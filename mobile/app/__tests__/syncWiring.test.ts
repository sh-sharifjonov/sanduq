// Подключение синка к vaultStore: сохранения через движок, хуки unlock/lock, открытие из Drive.
import { Vault, WrongPasswordError, VaultFormatError, type KdfParams } from '../../../packages/core/src/sanduq';
import { createVaultStore, type VaultStoreDeps } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { RemoteStorageError } from '../../../packages/sync/src/syncTypes';
import { iosUrlScheme, withGoogleSignIn, UNCONFIGURED_URL_SCHEME } from '../app.config';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const GOOD = 'correct horse battery staple';

async function setup(extra: Partial<VaultStoreDeps> = {}) {
  const files = new LocalVaultStore(new MemFs());
  const sodium = await testSodium();
  const deps: VaultStoreDeps = { sodium: async () => sodium, files, kdf: KDF, yieldToUi: async () => undefined, ...extra };
  return { files, deps, sodium, store: createVaultStore(deps) };
}

describe('сохранения через движок', () => {
  test('правка → deps.saveLocal (а не прямая запись файла)', async () => {
    const saveLocal = jest.fn(async (_v: Vault) => undefined);
    const { store, files } = await setup({ saveLocal });
    await store.getState().createVault(GOOD, GOOD, true);
    expect(saveLocal).toHaveBeenCalledTimes(1);
    expect(await files.exists()).toBe(false);   // запись — забота saveLocal

    expect((await store.getState().addEntry({ title: 'Mail' })).ok).toBe(true);
    expect(saveLocal).toHaveBeenCalledTimes(2);
  });

  test('сбой saveLocal при правке → «не удалось сохранить», изменение остаётся в памяти', async () => {
    let fail = false;
    const saveLocal = jest.fn(async (_v: Vault) => { if (fail) throw new Error('disk'); });
    const { store } = await setup({ saveLocal });
    await store.getState().createVault(GOOD, GOOD, true);
    fail = true;
    const r = await store.getState().addEntry({ title: 'Mail' });
    expect(r).toMatchObject({ ok: false });
    expect(store.getState().vault!.entriesList.map((e) => e.title)).toEqual(['Mail']);
  });
});

describe('хуки жизненного цикла', () => {
  test('onUnlocked: после создания и после unlock; notifyChanged увеличивает rev', async () => {
    const onUnlocked = jest.fn();
    const { store } = await setup({ onUnlocked });
    await store.getState().createVault(GOOD, GOOD, true);
    expect(onUnlocked).toHaveBeenCalledTimes(1);
    const [vault, notify] = onUnlocked.mock.calls[0] as [Vault, () => void];
    expect(vault).toBe(store.getState().vault);
    const rev = store.getState().rev;
    notify();
    expect(store.getState().rev).toBe(rev + 1);

    store.getState().lock();
    await store.getState().unlock(GOOD);
    expect(onUnlocked).toHaveBeenCalledTimes(2);
  });

  test('неверный пароль — onUnlocked не вызывается', async () => {
    const onUnlocked = jest.fn();
    const { store } = await setup({ onUnlocked });
    await store.getState().createVault(GOOD, GOOD, true);
    store.getState().lock();
    onUnlocked.mockClear();
    expect(await store.getState().unlock('wrong wrong wrong')).toEqual({ ok: false, error: 'wrongPassword' });
    expect(onUnlocked).not.toHaveBeenCalled();
  });

  test('onLock вызывается до очистки vault', async () => {
    let lockedAtHook: boolean | null = null;
    const holder: { vault: Vault | null } = { vault: null };
    const { store } = await setup({ onLock: () => { lockedAtHook = holder.vault!.isLocked; } });
    await store.getState().createVault(GOOD, GOOD, true);
    holder.vault = store.getState().vault;
    store.getState().lock();
    expect(lockedAtHook).toBe(false);
    expect(holder.vault!.isLocked).toBe(true);
    expect(store.getState().vault).toBeNull();
  });
});

describe('openFromDrive', () => {
  test('успех: vault открыт, onUnlocked вызван', async () => {
    const sodium = await testSodium();
    const remote = Vault.create(sodium, GOOD, KDF);
    const onUnlocked = jest.fn();
    const { store } = await setup({ openRemote: async () => remote, onUnlocked });
    expect(await store.getState().openFromDrive(GOOD)).toEqual({ ok: true });
    expect(store.getState().vault).toBe(remote);
    expect(onUnlocked).toHaveBeenCalledTimes(1);
  });

  type Open = (password: string) => Promise<Vault | null>;
  const cases: Array<[string, Open, string]> = [
    ['пусто в Drive', async () => null, 'noRemote'],
    ['неверный пароль', async () => { throw new WrongPasswordError(); }, 'wrongPassword'],
    ['повреждённый файл', async () => { throw new VaultFormatError('x'); }, 'corrupted'],
    ['нет сети / нет входа', async () => { throw new RemoteStorageError('transient', 'x'); }, 'network'],
  ];
  test.each(cases)('%s → %s', async (_n, openRemote, error) => {
    const { store } = await setup({ openRemote });
    expect(await store.getState().openFromDrive(GOOD)).toEqual({ ok: false, error });
    expect(store.getState().vault).toBeNull();
  });

  test('существующий локальный файл не перезаписывается', async () => {
    const openRemote = jest.fn(async () => null);
    const { store, files } = await setup({ openRemote });
    await files.write('existing');
    expect(await store.getState().openFromDrive(GOOD)).toEqual({ ok: false, error: 'alreadyExists' });
    expect(openRemote).not.toHaveBeenCalled();
  });
});

describe('app.config: Google Sign-In plugin', () => {
  test('URL scheme выводится из iOS client ID', () => {
    expect(iosUrlScheme({ EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '123-abc.apps.googleusercontent.com' }))
      .toBe('com.googleusercontent.apps.123-abc');
  });
  test('явный GOOGLE_IOS_URL_SCHEME важнее', () => {
    expect(iosUrlScheme({ GOOGLE_IOS_URL_SCHEME: 'com.googleusercontent.apps.zzz', EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '1.apps.googleusercontent.com' }))
      .toBe('com.googleusercontent.apps.zzz');
  });
  test('без настроек — безопасная заглушка (prebuild проходит), с обязательным префиксом plugin', () => {
    expect(iosUrlScheme({})).toBe(UNCONFIGURED_URL_SCHEME);
    expect(UNCONFIGURED_URL_SCHEME.startsWith('com.googleusercontent.apps.')).toBe(true);
  });
  test('plugin добавляется к существующим и не содержит секретов', () => {
    const cfg = withGoogleSignIn({ name: 'Sanduq', slug: 'sanduq', plugins: ['expo-router'] }, {});
    expect(cfg.plugins).toEqual(['expo-router', ['@react-native-google-signin/google-signin', { iosUrlScheme: UNCONFIGURED_URL_SCHEME }]]);
  });
});
