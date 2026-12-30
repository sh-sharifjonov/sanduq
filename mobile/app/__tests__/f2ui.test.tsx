// Экраны формата v2 (ADR 0008): TOTP на карточке и в редакторе, аварийный набор, код восстановления в Настройках,
// «Забыли пароль?», создание с кодом.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { useKit } from '../src/store/kitStore';
import { useFavorites } from '../src/store/favoritesStore';
import { useSettings } from '../src/store/settingsStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { EntryView } from '../src/ui/EntryView';
import { EntryEditor } from '../src/ui/EntryEditor';
import { EmergencyKit } from '../src/ui/EmergencyKit';
import { PURGE_LABEL, RecoverySettings } from '../src/ui/RecoverySettings';
import Recover from '../app/(auth)/recover';
import Unlock from '../app/(auth)/unlock';
import Create from '../app/(auth)/create';
import { router } from 'expo-router';
import { MemFs, testSodium } from './helpers';

const mockRouter = router as unknown as Record<'push' | 'back' | 'replace', jest.Mock>;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));
jest.mock('../src/services/biometricRuntime', () => ({
  biometric: { isEnabled: async () => false, label: () => 'Войти по отпечатку', unlock: jest.fn(), disable: jest.fn() },
}));
const mockClipboard = jest.fn();
jest.mock('../src/services/clipboard', () => ({
  ...jest.requireActual('../src/services/clipboard'),
  secretClipboard: { copy: (...a: unknown[]) => mockClipboard(...a) },
}));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'correct horse battery staple';
const NEW_PW = 'another horse battery staple';
const RFC = 'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';   // RFC 6238, t=59 с → 287082
let vault: Vault;
let files: LocalVaultStore;
let code: string;

async function openStoreWith(v: Vault) {
  await files.write(v.save());
  act(() => { useVaultStore.setState({ vault: v, rev: 1 }); });
}

beforeEach(async () => {
  jest.clearAllMocks();
  useFavorites.setState({ ids: [], loaded: true });
  useSettings.setState({ themeMode: 'system', loaded: true });
  useKit.getState().clear();
  const sodium = await testSodium();
  (jest.requireMock('../src/services/sodium') as { getSodium: jest.Mock }).getSodium.mockResolvedValue(sodium);
  files = new LocalVaultStore(new MemFs());
  defaultDeps.files = files;
  defaultDeps.kdf = KDF;
  defaultDeps.saveRotated = undefined;
  defaultDeps.driveLinked = undefined;
  const { generateRecoveryCode } = jest.requireActual('../../../packages/core/src/sanduq') as typeof import('../../../packages/core/src/sanduq');
  code = generateRecoveryCode(sodium);
  vault = Vault.create(sodium, PW, KDF, undefined, code);
  useVaultStore.setState({ vault: null, rev: 0, busy: false, passwordEnteredAt: null });
});
afterEach(() => { jest.useRealTimers(); });

describe('TOTP на карточке записи', () => {
  async function card(totp: string) {
    const e = vault.add({ title: 'GitHub', password: 'pw', totp });
    await openStoreWith(vault);
    render(<EntryView id={e.id} />);
  }

  test('код и секунды до смены, обновляется раз в секунду; касание копирует код через защищённый буфер', async () => {
    jest.useFakeTimers({ now: 59_000 });
    await card(RFC);
    expect(screen.getByTestId('totp-value').props.children).toBe('287 082');
    expect(screen.getByTestId('totp-left').props.children.join('')).toBe('1 с');
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByTestId('totp-value').props.children).not.toBe('287 082');
    expect(screen.getByTestId('totp-left').props.children.join('')).toBe('30 с');
    fireEvent.press(screen.getByLabelText('Копировать поле «Одноразовый код (TOTP)»'));
    expect(mockClipboard).toHaveBeenCalledTimes(1);
    expect(mockClipboard.mock.calls[0][0]).toMatch(/^\d{6}$/);
  });

  test('нераспознанное значение → «TOTP не распознан», без кода и без копирования', async () => {
    await card('otpauth://hotp/x?secret=ABC');
    expect(screen.getByText('TOTP не распознан')).toBeTruthy();
    expect(screen.queryByTestId('totp-value')).toBeNull();
  });

  test('без TOTP строки нет', async () => {
    await card('');
    expect(screen.queryByText('Одноразовый код (TOTP)')).toBeNull();
  });
});

describe('Коды восстановления (ADR 0012)', () => {
  const codes = [{ code: '1234 5678', used: true }, { code: 'a1b2c-3d4e5', used: false }];

  test('карточка: скрыты до «глаза»; касание копирует через защищённый буфер; галочка отмечает и сохраняет в файл v3', async () => {
    const e = vault.add({ title: 'GitHub', backupCodes: codes });
    await openStoreWith(vault);
    render(<EntryView id={e.id} />);
    expect(screen.getByText('Осталось 1 из 2')).toBeTruthy();
    expect(screen.queryByText('a1b2c-3d4e5')).toBeNull();
    fireEvent.press(screen.getByLabelText('Показать коды восстановления'));
    fireEvent.press(screen.getByLabelText('Копировать код восстановления 2'));
    expect(mockClipboard).toHaveBeenCalledWith('a1b2c-3d4e5');
    fireEvent.press(screen.getByLabelText('Код 2: отметить использованным'));
    await waitFor(() => expect(screen.getByText('Осталось 0 из 2')).toBeTruthy());
    expect(JSON.parse((await files.read())!).version).toBe(3);
  });

  test('редактор: вставленный список делится на коды; сохранённые скрыты, отметки остаются', async () => {
    const e = vault.add({ title: 'GitHub', backupCodes: codes });
    await openStoreWith(vault);
    render(<EntryEditor id={e.id} />);
    expect(screen.queryByLabelText('Коды восстановления')).toBeNull();
    fireEvent.press(screen.getByLabelText('Показать коды восстановления'));
    const field = screen.getByLabelText('Коды восстановления');
    expect(field.props.value).toBe('1234 5678\na1b2c-3d4e5');
    fireEvent.changeText(field, '1. 1234 5678\t2. 2345 6789');
    fireEvent(field, 'blur');
    expect(screen.getByLabelText('Коды восстановления').props.value).toBe('1234 5678\n2345 6789');
    await act(async () => { fireEvent.press(screen.getByText('Сохранить')); });
    await waitFor(() => expect(vault.find(e.id)!.backupCodes)
      .toEqual([{ code: '1234 5678', used: true }, { code: '2345 6789', used: false }]));
  });
});

describe('TOTP в редакторе', () => {
  test('поле скрыто как пароль; мусор → ошибка и «Сохранить» недоступно; секрет нормализуется и сохраняется', async () => {
    await openStoreWith(vault);
    render(<EntryEditor />);
    const field = screen.getByLabelText('Одноразовый код (TOTP)');
    expect(field.props.secureTextEntry).toBe(true);
    fireEvent.press(screen.getByLabelText('Показать секрет TOTP'));
    expect(screen.getByLabelText('Одноразовый код (TOTP)').props.secureTextEntry).toBe(false);

    fireEvent.changeText(screen.getByLabelText('Название *'), 'Почта');
    fireEvent.changeText(field, 'not*base32!');
    expect(screen.getByText(/не является корректным base32/)).toBeTruthy();
    expect(screen.getByLabelText('Сохранить').props.accessibilityState.disabled).toBe(true);

    fireEvent.changeText(field, 'jbswy3dpehpk3pxp');
    expect(screen.getByLabelText('Сохранить').props.accessibilityState.disabled).toBe(false);
    await act(async () => { fireEvent.press(screen.getByLabelText('Сохранить')); });
    expect(vault.entriesList.find((e) => e.title === 'Почта')!.totp).toBe('otpauth://totp/Sanduq?secret=JBSWY3DPEHPK3PXP');
  });
});

describe('аварийный набор', () => {
  test('код группами, без «копировать»; «Я записал код» — только после последней группы; затем код затирается', () => {
    act(() => { useKit.getState().show('ABCDE-FGHJK-MNPQR-STVWX-YZ012', 'vault'); });
    render(<EmergencyKit />);
    expect(screen.getByTestId('kit-group-0').props.children).toBe('ABCDE');
    expect(screen.getByTestId('kit-group-4').props.children).toBe('YZ012');
    expect(screen.queryByLabelText(/копир/i)).toBeNull();
    const done = () => screen.getByLabelText('Я записал код');
    expect(done().props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText('Последняя группа кода (5 символов)'), 'yz013');
    expect(done().props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText('Последняя группа кода (5 символов)'), 'yz012');
    expect(done().props.accessibilityState.disabled).toBe(false);
    fireEvent.press(done());
    expect(mockRouter.replace).toHaveBeenCalledWith('/vault');
    expect(useKit.getState().code).toBeNull();
  });

  test('из Настроек — назад; без кода экран ничего не показывает', () => {
    act(() => { useKit.getState().show('ABCDE-FGHJK-MNPQR-STVWX-YZ012', 'back'); });
    const { unmount } = render(<EmergencyKit />);
    fireEvent.changeText(screen.getByLabelText('Последняя группа кода (5 символов)'), 'YZ012');
    fireEvent.press(screen.getByLabelText('Я записал код'));
    expect(mockRouter.back).toHaveBeenCalled();
    unmount();
    render(<EmergencyKit />);
    expect(screen.queryByTestId('kit-group-0')).toBeNull();
  });
});

describe('Настройки: код восстановления и смена пароля', () => {
  const fill = (label: string, v: string) => fireEvent.changeText(screen.getByLabelText(label), v);

  test('кода нет → напоминание и «Создать код»; неверный пароль — ошибка, верный — экран набора', async () => {
    const sodium = await testSodium();
    await openStoreWith(Vault.create(sodium, PW, KDF));
    render(<RecoverySettings />);
    expect(screen.getByText(/Код восстановления не создан/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Создать код восстановления'));
    fill('Текущий мастер-пароль', 'wrong password!!');
    await act(async () => { fireEvent.press(screen.getByLabelText('Создать')); });
    expect(await screen.findByText('Неверный мастер-пароль.')).toBeTruthy();
    expect(useKit.getState().code).toBeNull();
    fill('Текущий мастер-пароль', PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Создать')); });
    await waitFor(() => expect(useKit.getState().code).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/));
    expect(useKit.getState().then).toBe('back');
    expect(mockRouter.push).toHaveBeenCalledWith('/vault/kit');
    expect(useVaultStore.getState().vault!.hasRecoveryCode).toBe(true);
  });

  test('смена пароля с кодом: просит код; «у меня его нет» → выпускается новый', async () => {
    await openStoreWith(vault);
    render(<RecoverySettings />);
    expect(screen.getByText(/Код восстановления создан/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Сменить мастер-пароль'));
    fill('Текущий мастер-пароль', PW);
    fill('Новый мастер-пароль (не короче 12 символов)', NEW_PW);
    fill('Повторите новый пароль', NEW_PW);
    fill('Код восстановления', 'ABCDE-ABCDE-ABCDE-ABCDE-ABCDE');
    await act(async () => { fireEvent.press(screen.getByLabelText('Сменить пароль')); });
    expect(await screen.findByText('Неверный код восстановления.')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Его нет — выпустить новый'));
    expect(screen.queryByLabelText('Код восстановления')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByLabelText('Сменить пароль')); });
    await waitFor(() => expect(useKit.getState().code).not.toBeNull());
    expect(useKit.getState().code).not.toBe(code);
    const sodium = await testSodium();
    Vault.open(sodium, (await files.read())!, NEW_PW).lock();
  });

  test('смена пароля с верным кодом: нового кода нет, пароль сменён', async () => {
    await openStoreWith(vault);
    render(<RecoverySettings />);
    fireEvent.press(screen.getByLabelText('Сменить мастер-пароль'));
    fill('Текущий мастер-пароль', PW);
    fill('Новый мастер-пароль (не короче 12 символов)', NEW_PW);
    fill('Повторите новый пароль', NEW_PW);
    fill('Код восстановления', code.toLowerCase());
    await act(async () => { fireEvent.press(screen.getByLabelText('Сменить пароль')); });
    const sodium = await testSodium();
    await waitFor(() => expect(Vault.open(sodium, useVaultStore.getState().vault!.save(), NEW_PW)).toBeTruthy());
    expect(useKit.getState().code).toBeNull();
    expect(useVaultStore.getState().vault!.hasRecoveryCode).toBe(true);
    Vault.open(sodium, (await files.read())!, NEW_PW).lock();
    Vault.openWithRecoveryCode(sodium, (await files.read())!, code).lock();   // прежний код продолжает работать
  });

  test('«Удалить старые версии из Google Drive»: только при входе в Google, включена по умолчанию, выбор уходит в синк', async () => {
    const saveRotated = jest.fn(async (v: Vault) => { await files.write(v.save()); });
    defaultDeps.saveRotated = saveRotated;
    await openStoreWith(vault);
    const view = render(<RecoverySettings />);
    fireEvent.press(screen.getByLabelText('Новый код восстановления'));
    expect(screen.queryByLabelText(PURGE_LABEL)).toBeNull();   // без Google галочки нет
    view.rerender(<RecoverySettings drive />);
    expect(screen.getByLabelText(PURGE_LABEL).props.accessibilityState.checked).toBe(true);
    fireEvent.press(screen.getByLabelText(PURGE_LABEL));
    fill('Текущий мастер-пароль', PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Создать')); });
    await waitFor(() => expect(saveRotated).toHaveBeenCalledWith(expect.anything(), false));
  });

  test('удалить код', async () => {
    await openStoreWith(vault);
    render(<RecoverySettings />);
    fireEvent.press(screen.getByLabelText('Удалить код восстановления'));
    fill('Текущий мастер-пароль', PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Удалить')); });
    await waitFor(() => expect(useVaultStore.getState().vault!.hasRecoveryCode).toBe(false));
    expect(screen.getByText(/Код восстановления не создан/)).toBeTruthy();
  });
});

describe('вход, восстановление и создание', () => {
  test('на экране входа есть «Забыли пароль?»', async () => {
    render(<Unlock />);
    fireEvent.press(screen.getByLabelText('Забыли пароль?'));
    expect(mockRouter.push).toHaveBeenCalledWith('/recover');
  });

  test('восстановление: код + новый пароль → хранилище открыто, показан НОВЫЙ код', async () => {
    await files.write(vault.save());
    render(<Recover />);
    fireEvent.changeText(screen.getByLabelText('Код восстановления'), code);
    fireEvent.changeText(screen.getByLabelText('Новый мастер-пароль (не короче 12 символов)'), NEW_PW);
    fireEvent.changeText(screen.getByLabelText('Повторите новый пароль'), NEW_PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Восстановить')); });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/vault/kit'));
    expect(useVaultStore.getState().vault).not.toBeNull();
    expect(useKit.getState()).toMatchObject({ then: 'vault' });
    expect(useKit.getState().code).not.toBe(code);
  });

  test('восстановление на устройстве, связанном с Drive: галочка есть, выбор уходит в синк', async () => {
    await files.write(vault.save());
    const saveRotated = jest.fn(async (v: Vault) => { await files.write(v.save()); });
    defaultDeps.saveRotated = saveRotated;
    defaultDeps.driveLinked = async () => true;
    render(<Recover />);
    fireEvent.press(await screen.findByLabelText(PURGE_LABEL));
    fireEvent.changeText(screen.getByLabelText('Код восстановления'), code);
    fireEvent.changeText(screen.getByLabelText('Новый мастер-пароль (не короче 12 символов)'), NEW_PW);
    fireEvent.changeText(screen.getByLabelText('Повторите новый пароль'), NEW_PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Восстановить')); });
    await waitFor(() => expect(saveRotated).toHaveBeenCalledWith(expect.anything(), false));
  });

  test('восстановление: неверный код — ошибка, хранилище закрыто', async () => {
    await files.write(vault.save());
    render(<Recover />);
    fireEvent.changeText(screen.getByLabelText('Код восстановления'), 'ABCDE-ABCDE-ABCDE-ABCDE-ABCDE');
    fireEvent.changeText(screen.getByLabelText('Новый мастер-пароль (не короче 12 символов)'), NEW_PW);
    fireEvent.changeText(screen.getByLabelText('Повторите новый пароль'), NEW_PW);
    await act(async () => { fireEvent.press(screen.getByLabelText('Восстановить')); });
    expect(await screen.findByText('Неверный код восстановления.')).toBeTruthy();
    expect(useVaultStore.getState().vault).toBeNull();
  });

  const fillCreate = () => {
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль (не короче 12 символов)'), PW);
    fireEvent.changeText(screen.getByLabelText('Повторите пароль'), PW);
  };
  const switches = () => screen.getAllByRole('switch');   // [0] «я понимаю», [1] «код восстановления»

  test('создание: код предлагается по умолчанию → экран набора', async () => {
    render(<Create />);
    expect(switches()[1].props.accessibilityState.checked).toBe(true);
    fillCreate();
    fireEvent.press(switches()[0]);
    await act(async () => { fireEvent.press(screen.getByLabelText('Создать')); });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/vault/kit'));
    expect(useKit.getState()).toMatchObject({ then: 'vault' });
    expect(useKit.getState().code).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(useVaultStore.getState().vault!.hasRecoveryCode).toBe(true);
  });

  test('создание: код можно отложить → сразу в хранилище, напоминание в Настройках', async () => {
    render(<Create />);
    fillCreate();
    fireEvent.press(switches()[0]);
    fireEvent.press(switches()[1]);
    await act(async () => { fireEvent.press(screen.getByLabelText('Создать')); });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/vault'));
    expect(useKit.getState().code).toBeNull();
    expect(useVaultStore.getState().vault!.hasRecoveryCode).toBe(false);
  });
});
