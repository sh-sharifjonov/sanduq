// Ротации vault key и код восстановления в сторе (ADR 0008 §1–§2, решения 1, 3, 4): создание, смена пароля, код, «Забыли пароль?».
import {
  NoRecoveryCodeError, Vault, WrongPasswordError, type KdfParams,
} from '../../../packages/core/src/sanduq';
import { createVaultStore } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'correct horse battery staple';
const NEW_PW = 'another horse battery staple';

async function setup(withRecovery = true) {
  const sodium = await testSodium();
  const files = new LocalVaultStore(new MemFs());
  const onRotated = jest.fn();
  const store = createVaultStore({ sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, onRotated });
  const created = await store.getState().createVault(PW, PW, true, withRecovery);
  const file = async () => (await files.read())!;
  return { sodium, files, store, onRotated, created, file, code: created.ok ? created.recoveryCode : undefined };
}

describe('создание', () => {
  test('с кодом: код выдан один раз, слот записан, хранилище открывается и паролем, и кодом', async () => {
    const { created, store, sodium, file } = await setup(true);
    expect(created.ok && created.recoveryCode).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(store.getState().vault!.hasRecoveryCode).toBe(true);
    const code = (created as { recoveryCode: string }).recoveryCode;
    expect(Vault.openWithRecoveryCode(sodium, await file(), code).hasRecoveryCode).toBe(true);
    expect(Vault.open(sodium, await file(), PW)).toBeTruthy();
    expect(JSON.stringify(store.getState())).not.toContain(code);   // в состоянии кода нет
  });

  test('отложить: без кода (по умолчанию), файл без слота recovery', async () => {
    const { created, store, sodium, file } = await setup(false);
    expect(created).toEqual({ ok: true });
    expect(store.getState().vault!.hasRecoveryCode).toBe(false);
    await expect(Promise.resolve().then(async () => Vault.openWithRecoveryCode(sodium, await file(), 'ABCDE-ABCDE-ABCDE-ABCDE-ABCDE')))
      .rejects.toBeInstanceOf(NoRecoveryCodeError);
  });
});

describe('rotate: галочка «Удалить старые версии» доходит до синка', () => {
  test('смена пароля и восстановление по коду — через saveRotated; по умолчанию purge = true', async () => {
    const sodium = await testSodium();
    const files = new LocalVaultStore(new MemFs());
    const saveRotated = jest.fn(async (v: Vault) => { await files.write(v.save()); });
    const store = createVaultStore({ sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, saveRotated });
    const created = await store.getState().createVault(PW, PW, true, true);
    expect(await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'new' }, purge: false })).toMatchObject({ ok: true });
    expect(saveRotated).toHaveBeenLastCalledWith(expect.anything(), false);
    const r = await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'new' } });
    expect(saveRotated).toHaveBeenLastCalledWith(expect.anything(), true);
    store.getState().lock();
    expect(created.ok).toBe(true);
    expect(await store.getState().recoverWithCode((r as { recoveryCode: string }).recoveryCode, NEW_PW, NEW_PW, false)).toMatchObject({ ok: true });
    expect(saveRotated).toHaveBeenLastCalledWith(expect.anything(), false);
  });
});

describe('rotate: запись на устройство упала', () => {
  test('новый код всё равно показан: ротация уже в памяти и уйдёт со следующим сохранением/синком', async () => {
    const sodium = await testSodium();
    const files = new LocalVaultStore(new MemFs());
    let fail = false;
    const onRotated = jest.fn();
    const store = createVaultStore({
      sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined, onRotated,
      saveLocal: async (v) => { if (fail) throw new Error('disk full'); await files.write(v.save()); },
    });
    await store.getState().createVault(PW, PW, true, false);
    fail = true;
    const r = await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'new' } });
    expect(r.ok && r.recoveryCode).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(store.getState().vault!.checkRecoveryCode((r as { recoveryCode: string }).recoveryCode)).toBe(true);
    expect(onRotated).toHaveBeenCalled();
  });
});

describe('rotate: подтверждение паролем', () => {
  test('неверный текущий пароль — ничего не меняется', async () => {
    const { store, file, onRotated } = await setup(false);
    const before = await file();
    const kid = store.getState().vault!.keyId;
    expect(await store.getState().rotate({ currentPassword: 'wrong password!!', recovery: { mode: 'new' } }))
      .toEqual({ ok: false, error: 'wrongPassword' });
    expect(store.getState().vault!.keyId).toBe(kid);
    expect(await file()).toBe(before);
    expect(onRotated).not.toHaveBeenCalled();
  });

  test('короткий или несовпавший новый пароль — до вычислений', async () => {
    const { store } = await setup(false);
    expect(await store.getState().rotate({ currentPassword: PW, newPassword: 'short', confirm: 'short', recovery: { mode: 'none' } }))
      .toEqual({ ok: false, error: 'tooShort' });
    expect(await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: 'x', recovery: { mode: 'none' } }))
      .toEqual({ ok: false, error: 'mismatch' });
  });
});

describe('код восстановления в Настройках', () => {
  test('создать (отложенный): ротация, новый kid, код выдан, файл открывается им', async () => {
    const { store, sodium, file, onRotated } = await setup(false);
    const kid = store.getState().vault!.keyId;
    const r = await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'new' } });
    expect(r.ok && r.recoveryCode).toBeTruthy();
    expect(store.getState().vault!.keyId).not.toBe(kid);
    expect(store.getState().vault!.hasRecoveryCode).toBe(true);
    expect(onRotated).toHaveBeenCalledTimes(1);
    Vault.openWithRecoveryCode(sodium, await file(), (r as { recoveryCode: string }).recoveryCode).lock();
    Vault.open(sodium, await file(), PW).lock();   // пароль прежний
  });

  test('новый код: прежний перестаёт работать', async () => {
    const { store, sodium, file, code } = await setup(true);
    const r = await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'new' } });
    const fresh = (r as { recoveryCode: string }).recoveryCode;
    expect(fresh).not.toBe(code);
    await expect(Promise.resolve().then(async () => Vault.openWithRecoveryCode(sodium, await file(), code!))).rejects.toBeInstanceOf(WrongPasswordError);
    Vault.openWithRecoveryCode(sodium, await file(), fresh).lock();
  });

  test('удалить код: слот убран, ротация', async () => {
    const { store, sodium, file } = await setup(true);
    const kid = store.getState().vault!.keyId;
    expect(await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'none' } })).toEqual({ ok: true });
    expect(store.getState().vault!.hasRecoveryCode).toBe(false);
    expect(store.getState().vault!.keyId).not.toBe(kid);
    await expect(Promise.resolve().then(async () => Vault.openWithRecoveryCode(sodium, await file(), 'ABCDE-ABCDE-ABCDE-ABCDE-ABCDE')))
      .rejects.toBeInstanceOf(NoRecoveryCodeError);
  });
});

describe('смена пароля (решение 3)', () => {
  test('с кодом: прежний код сохраняется; новый пароль открывает, старый — нет', async () => {
    const { store, sodium, file, code } = await setup(true);
    const kid = store.getState().vault!.keyId;
    const r = await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'keep', code: code!.toLowerCase() } });
    expect(r).toEqual({ ok: true });   // новый код не выпускается
    expect(store.getState().vault!.keyId).not.toBe(kid);
    Vault.open(sodium, await file(), NEW_PW).lock();
    await expect(Promise.resolve().then(async () => Vault.open(sodium, await file(), PW))).rejects.toBeInstanceOf(WrongPasswordError);
    Vault.openWithRecoveryCode(sodium, await file(), code!).lock();
  });

  test('неверный код — wrongCode, ничего не меняется', async () => {
    const { store, file } = await setup(true);
    const before = await file();
    for (const bad of ['ABCDE-ABCDE-ABCDE-ABCDE-ABCDE', 'мусор']) {
      expect(await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'keep', code: bad } }))
        .toEqual({ ok: false, error: 'wrongCode' });
    }
    expect(await file()).toBe(before);
  });

  test('«у меня его нет» → выпущен новый код, прежний не работает', async () => {
    const { store, sodium, file, code } = await setup(true);
    const r = await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'new' } });
    const fresh = (r as { recoveryCode: string }).recoveryCode;
    expect(fresh).toBeTruthy();
    await expect(Promise.resolve().then(async () => Vault.openWithRecoveryCode(sodium, await file(), code!))).rejects.toBeInstanceOf(WrongPasswordError);
    Vault.openWithRecoveryCode(sodium, await file(), fresh).lock();
  });

  test('keep без слота кода — noRecovery', async () => {
    const { store } = await setup(false);
    expect(await store.getState().rotate({ currentPassword: PW, recovery: { mode: 'keep', code: 'ABCDE-ABCDE-ABCDE-ABCDE-ABCDE' } }))
      .toEqual({ ok: false, error: 'noRecovery' });
  });

  test('записи сохраняются при ротации', async () => {
    const { store, sodium, file } = await setup(false);
    await store.getState().addEntry({ title: 'GH', password: 'p' });
    await store.getState().rotate({ currentPassword: PW, newPassword: NEW_PW, confirm: NEW_PW, recovery: { mode: 'none' } });
    expect(Vault.open(sodium, await file(), NEW_PW).entriesList.map((e) => e.title)).toEqual(['GH']);
  });
});

describe('«Забыли пароль?» (решение 4)', () => {
  async function locked() {
    const a = await setup(true);
    await a.store.getState().addEntry({ title: 'GH', password: 'p' });
    a.store.getState().lock();
    return a;
  }

  test('код + новый пароль: хранилище открыто, пароль и код — новые, старые не работают, записи целы', async () => {
    const { store, sodium, file, code, onRotated } = await locked();
    const r = await store.getState().recoverWithCode(code!, NEW_PW, NEW_PW);
    const fresh = (r as { recoveryCode: string }).recoveryCode;
    expect(r.ok && fresh).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(fresh).not.toBe(code);
    expect(store.getState().vault!.entriesList.map((e) => e.title)).toEqual(['GH']);
    expect(store.getState().passwordEnteredAt).not.toBeNull();
    expect(onRotated).toHaveBeenCalledTimes(1);
    Vault.open(sodium, await file(), NEW_PW).lock();
    await expect(Promise.resolve().then(async () => Vault.open(sodium, await file(), PW))).rejects.toBeInstanceOf(WrongPasswordError);
    await expect(Promise.resolve().then(async () => Vault.openWithRecoveryCode(sodium, await file(), code!))).rejects.toBeInstanceOf(WrongPasswordError);
    Vault.openWithRecoveryCode(sodium, await file(), fresh).lock();
  });

  test('неверный или неправильного формата код — wrongCode, не открыто', async () => {
    const { store } = await locked();
    for (const bad of ['ABCDE-ABCDE-ABCDE-ABCDE-ABCDE', 'коротко']) {
      expect(await store.getState().recoverWithCode(bad, NEW_PW, NEW_PW)).toEqual({ ok: false, error: 'wrongCode' });
    }
    expect(store.getState().vault).toBeNull();
  });

  test('новый пароль обязателен: короткий и несовпавший отклоняются', async () => {
    const { store, code } = await locked();
    expect(await store.getState().recoverWithCode(code!, 'short', 'short')).toEqual({ ok: false, error: 'tooShort' });
    expect(await store.getState().recoverWithCode(code!, NEW_PW, 'x')).toEqual({ ok: false, error: 'mismatch' });
    expect(store.getState().vault).toBeNull();
  });

  test('в хранилище нет кода — noRecovery', async () => {
    const { store } = await setup(false);
    store.getState().lock();
    expect(await store.getState().recoverWithCode('ABCDE-ABCDE-ABCDE-ABCDE-ABCDE', NEW_PW, NEW_PW)).toEqual({ ok: false, error: 'noRecovery' });
  });
});
