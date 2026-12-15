import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import {
  BIOMETRIC_KEY_NAME, BIOMETRIC_MAX_AGE_MS, BIOMETRIC_META_NAME, createBiometric,
  type LocalAuthLike, type SecureStoreLike,
} from '../src/services/biometric';
import { BIOMETRIC_PROMPT, refreshBiometricKey, unlockWithBiometric } from '../src/services/biometricFlow';
import { createVaultStore } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PASSCODE = 'WHEN_PASSCODE_SET_THIS_DEVICE_ONLY';

function fakeSecure() {
  const items = new Map<string, string>();
  const calls: Array<{ key: string; options?: object }> = [];
  const s = {
    items, calls,
    getFails: null as Error | null,
    WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: PASSCODE,
    async setItemAsync(key: string, value: string, options?: object) { calls.push({ key, options }); items.set(key, value); },
    async getItemAsync(key: string) {
      if (key === BIOMETRIC_KEY_NAME && s.getFails) throw s.getFails;
      return items.get(key) ?? null;
    },
    async deleteItemAsync(key: string) { items.delete(key); },
  };
  return s satisfies SecureStoreLike & object;
}

async function setup(hw = true, enrolled = true, os: 'ios' | 'android' = 'android') {
  const sodium = await testSodium();
  const secure = fakeSecure();
  const auth: LocalAuthLike = { hasHardwareAsync: async () => hw, isEnrolledAsync: async () => enrolled };
  const clock = { t: T0 };
  const bio = createBiometric({ secure, auth, sodium: async () => sodium, now: () => clock.t, os });
  return { sodium, secure, bio, clock };
}

/** Начальное время часов setup(): мастер-пароль «введён» в этот момент. */
const T0 = 1_000_000_000;

const KEY = () => new Uint8Array(32).map((_, i) => i + 1);

describe('включение', () => {
  test('ключ хранится с requireAuthentication и WhenPasscodeSetThisDeviceOnly; мастер-пароля там нет', async () => {
    const { bio, secure } = await setup();
    expect(await bio.enable(KEY(), 'kid1', T0)).toBe(true);
    const keyCall = secure.calls.find((c) => c.key === BIOMETRIC_KEY_NAME)!;
    expect(keyCall.options).toEqual({ requireAuthentication: true, keychainAccessible: PASSCODE });
    expect(await bio.isEnabled()).toBe(true);
  });

  test('нет биометрии на устройстве — не включается и ничего не пишет', async () => {
    const a = await setup(true, false);
    expect(await a.bio.isAvailable()).toBe(false);
    expect(await a.bio.enable(KEY(), 'kid1', T0)).toBe(false);
    expect(a.secure.items.size).toBe(0);
    const b = await setup(false, false);
    expect(await b.bio.enable(KEY(), 'kid1', T0)).toBe(false);
  });

  test('подписи кнопки', async () => {
    expect((await setup(true, true, 'ios')).bio.label()).toContain('Face ID');
    expect((await setup(true, true, 'android')).bio.label()).toContain('отпечатк');
  });
});

describe('разблокировка', () => {
  test('успех возвращает исходный ключ', async () => {
    const { bio } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    const r = await bio.unlock('p');
    expect(r.ok && [...r.key]).toEqual([...KEY()]);
  });

  test('выключено → off', async () => {
    const { bio } = await setup();
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'off' });
  });

  test('биометрия изменилась (null) → ключ удалён, нужен пароль', async () => {
    const { bio, secure } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    secure.items.delete(BIOMETRIC_KEY_NAME);   // ОС инвалидировала ключ
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'invalidated' });
    expect(secure.items.size).toBe(0);
    expect(await bio.isEnabled()).toBe(false);
  });

  test('ошибка чтения (инвалидация) → ключ удалён', async () => {
    const { bio, secure } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    secure.getFails = new Error('Key permanently invalidated');
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'invalidated' });
    expect(secure.items.size).toBe(0);
  });

  test('отмена диалога — ключ остаётся', async () => {
    const { bio, secure } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    secure.getFails = new Error('User canceled the authentication');
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'canceled' });
    expect(secure.items.has(BIOMETRIC_KEY_NAME)).toBe(true);
  });
});

describe('срок 7 дней без мастер-пароля', () => {
  test('6 дней — работает, 7 — сброс', async () => {
    const { bio, secure, clock } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    clock.t += BIOMETRIC_MAX_AGE_MS - 1;
    expect(await bio.isEnabled()).toBe(true);
    clock.t += 1;
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'expired' });
    expect(secure.items.size).toBe(0);
  });

  test('ввод мастер-пароля продлевает срок', async () => {
    const { bio, clock } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    clock.t += BIOMETRIC_MAX_AGE_MS - 1000;
    await bio.notePasswordEntered();
    clock.t += BIOMETRIC_MAX_AGE_MS - 1000;
    expect(await bio.isEnabled()).toBe(true);
  });

  test('notePasswordEntered при выключенной биометрии ничего не создаёт', async () => {
    const { bio, secure } = await setup();
    await bio.notePasswordEntered();
    expect(secure.items.size).toBe(0);
  });

  test('биометрию убрали из системы — isEnabled сбрасывает', async () => {
    const { bio, secure } = await setup();
    await bio.enable(KEY(), 'kid1', T0);
    const auth = createBiometric({ secure, auth: { hasHardwareAsync: async () => true, isEnrolledAsync: async () => false },
      sodium: async () => testSodium(), now: () => 0, os: 'android' });
    secure.items.set(BIOMETRIC_META_NAME, JSON.stringify({ lastPasswordAt: 0 }));
    expect(await auth.isEnabled()).toBe(false);
    expect(secure.items.size).toBe(0);
  });
});

describe('склейка с хранилищем', () => {
  async function vaultSetup() {
    const a = await setup();
    const fs = new MemFs();
    const files = new LocalVaultStore(fs);
    const store = createVaultStore({ sodium: async () => a.sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, now: () => a.clock.t });
    await files.write(Vault.create(a.sodium, 'correct horse battery staple', FAST_KDF).save());
    return { ...a, store, files };
  }

  test('пароль → включить биометрию → блокировка → вход ключом; ключ затирается', async () => {
    const { store, bio, sodium } = await vaultSetup();
    expect((await store.getState().unlock('correct horse battery staple')).ok).toBe(true);
    const exported = store.getState().exportVaultKey()!;
    expect(exported.length).toBe(32);
    await bio.enable(exported, store.getState().vault!.keyId, store.getState().passwordEnteredAt!);
    sodium.memzero(exported);
    store.getState().lock();
    expect(store.getState().exportVaultKey()).toBeNull();

    let seen: Uint8Array | null = null;
    const outcome = await unlockWithBiometric(bio, (k, id) => { seen = k; return store.getState().unlockWithKey(k, id); }, async () => sodium);
    expect(outcome).toBe('ok');
    expect(store.getState().vault).not.toBeNull();
    expect([...seen!].every((b) => b === 0)).toBe(true);   // буфер ключа затёрт
  });

  test('сессия по биометрии не продлевает 7 дней: выкл → вкл без пароля невозможно', async () => {
    const { store, bio, sodium, clock, secure } = await vaultSetup();
    await store.getState().unlock('correct horse battery staple');
    const k = store.getState().exportVaultKey()!;
    expect(await bio.enable(k, store.getState().vault!.keyId, store.getState().passwordEnteredAt!)).toBe(true);
    sodium.memzero(k);
    store.getState().lock();
    expect(store.getState().passwordEnteredAt).toBeNull();

    clock.t += 6 * 24 * 60 * 60 * 1000;   // 6 дней спустя — вход по биометрии
    expect(await unlockWithBiometric(bio, (key, id) => store.getState().unlockWithKey(key, id), async () => sodium)).toBe('ok');
    expect(store.getState().passwordEnteredAt).toBeNull();   // пароль в этой сессии не вводился

    // Даже если отключить и включить заново с меткой исходного ввода пароля, срок не сдвигается.
    await bio.disable();
    const k2 = store.getState().exportVaultKey()!;
    expect(await bio.enable(k2, store.getState().vault!.keyId, T0)).toBe(true);
    clock.t += 2 * 24 * 60 * 60 * 1000;   // итого 8 дней с ввода пароля
    expect(await bio.isEnabled()).toBe(false);
    expect(secure.items.has(BIOMETRIC_KEY_NAME)).toBe(false);
  });

  test('включение с меткой пароля старше 7 дней отклоняется', async () => {
    const { bio, clock } = await setup();
    clock.t = T0 + BIOMETRIC_MAX_AGE_MS;
    expect(await bio.enable(KEY(), 'kid1', T0)).toBe(false);
    expect(await bio.isEnabled()).toBe(false);
  });

  test('отмена биометрии — vault остаётся заблокированным', async () => {
    const { store, bio, secure, sodium } = await vaultSetup();
    await store.getState().unlock('correct horse battery staple');
    const k = store.getState().exportVaultKey()!;
    await bio.enable(k, store.getState().vault!.keyId, store.getState().passwordEnteredAt!);
    store.getState().lock();
    secure.getFails = new Error('User canceled the operation.');
    expect(await unlockWithBiometric(bio, store.getState().unlockWithKey, async () => sodium)).toBe('canceled');
    expect(store.getState().vault).toBeNull();
  });

  test('чужой ключ не открывает хранилище', async () => {
    const { store, sodium, files } = await vaultSetup();
    const kid = JSON.parse((await files.read())!).kid as string;
    const r = await store.getState().unlockWithKey(sodium.randombytes_buf(32), kid);
    expect(r.ok).toBe(false);
    expect(store.getState().vault).toBeNull();
  });

  test('onMasterPasswordEntered — при пароле, но не при биометрии', async () => {
    const a = await setup();
    const fs = new MemFs();
    const files = new LocalVaultStore(fs);
    const onMasterPasswordEntered = jest.fn();
    const store = createVaultStore({ sodium: async () => a.sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, onMasterPasswordEntered });
    await files.write(Vault.create(a.sodium, 'correct horse battery staple', FAST_KDF).save());
    await store.getState().unlock('correct horse battery staple');
    expect(onMasterPasswordEntered).toHaveBeenCalledTimes(1);
    const k = store.getState().exportVaultKey()!;
    const kid = store.getState().vault!.keyId;
    store.getState().lock();
    await store.getState().unlockWithKey(k, kid);
    expect(onMasterPasswordEntered).toHaveBeenCalledTimes(1);
    expect(BIOMETRIC_PROMPT.length).toBeGreaterThan(0);
  });
});

describe('ключ с kid и ротация (ADR 0008 §3)', () => {
  const PW = 'correct horse battery staple';
  const NEW_PW = 'another horse battery staple';

  async function opened() {
    const a = await setup();
    const files = new LocalVaultStore(new MemFs());
    const onRotated = jest.fn();
    const store = createVaultStore({
      sodium: async () => a.sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, now: () => a.clock.t,
      onRotated: (v) => { onRotated(v); void refreshBiometricKey(a.bio, v, async () => a.sodium); },
    });
    await store.getState().createVault(PW, PW, true);
    const key = store.getState().exportVaultKey()!;
    await a.bio.enable(key, store.getState().vault!.keyId, store.getState().passwordEnteredAt!);
    a.sodium.memzero(key);
    return { ...a, store, files, onRotated };
  }

  test('в хранилище ОС лежит JSON {kid, key}, а unlock возвращает оба', async () => {
    const { store, secure, bio } = await opened();
    const raw = JSON.parse(secure.items.get(BIOMETRIC_KEY_NAME)!) as { kid: string; key: string };
    expect(raw.kid).toBe(store.getState().vault!.keyId);
    const r = await bio.unlock('p');
    expect(r.ok && r.keyId).toBe(raw.kid);
  });

  test('ротация на этом устройстве заменяет ключ: вход по биометрии продолжает работать', async () => {
    const { store, bio, sodium, onRotated } = await opened();
    const oldKid = store.getState().vault!.keyId;
    const r = await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'none' } });
    expect(r.ok).toBe(true);
    expect(onRotated).toHaveBeenCalledTimes(1);
    await Promise.resolve(); await Promise.resolve();   // refreshBiometricKey — fire-and-forget
    store.getState().lock();
    const outcome = await unlockWithBiometric(bio, store.getState().unlockWithKey, async () => sodium);
    expect(outcome).toBe('ok');
    expect(store.getState().vault!.keyId).not.toBe(oldKid);
  });

  test('ротация на другом устройстве: kid не совпал → ключ удалён, вход только паролем', async () => {
    const { store, bio, secure, sodium, files, clock } = await opened();
    // «Другое устройство» сменило пароль: в наш файл попал файл с новым kid.
    const other = createVaultStore({ sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, now: () => clock.t });
    store.getState().lock();
    await other.getState().unlock(PW);
    await other.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'none' } });
    other.getState().lock();

    const outcome = await unlockWithBiometric(bio, store.getState().unlockWithKey, async () => sodium);
    expect(outcome).toBe('rotated');
    expect(store.getState().vault).toBeNull();
    expect(secure.items.size).toBe(0);
    expect((await store.getState().unlock(NEW_PW)).ok).toBe(true);
  });

  test('файл v1 → пароль один раз, сохранённый ключ удаляется', async () => {
    const { store, bio, secure, sodium, files } = await opened();
    store.getState().lock();
    await files.write(JSON.stringify({ format: 'sanduq', version: 1 }));
    expect(await unlockWithBiometric(bio, store.getState().unlockWithKey, async () => sodium)).toBe('rotated');
    expect(secure.items.size).toBe(0);
  });

  test('старый формат (голый base64 ключа) сбрасывается без падения', async () => {
    const { bio, secure, sodium } = await setup();
    await bio.enable(KEY(), 'kid', T0);
    secure.items.set(BIOMETRIC_KEY_NAME, sodium.to_base64(KEY(), sodium.base64_variants.ORIGINAL));
    expect(await bio.unlock('p')).toEqual({ ok: false, reason: 'failed' });
    expect(secure.items.size).toBe(0);
    expect(await bio.isEnabled()).toBe(false);
  });

  test('replaceKey: при выключенной биометрии ничего не создаёт; при включённой — новый kid и срок заново', async () => {
    const { bio, secure, clock } = await setup();
    await bio.replaceKey(KEY(), 'k1');
    expect(secure.items.size).toBe(0);
    await bio.enable(KEY(), 'k1', T0);
    clock.t += BIOMETRIC_MAX_AGE_MS - 1000;
    await bio.replaceKey(KEY().map((b) => b + 1), 'k2');
    clock.t += BIOMETRIC_MAX_AGE_MS - 1000;   // от замены прошло меньше 7 дней
    const r = await bio.unlock('p');
    expect(r.ok && r.keyId).toBe('k2');
  });
});
