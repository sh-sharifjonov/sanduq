// Окно автозаполнения (ADR 0014): данные уходят системе только после явного выбора, для чужого адреса и приложения — после вопроса.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { AutofillWindow, APP_WARNING, EMPTY_ENTRY_TEXT, FILL_FAILED_TEXT, NO_CODES_TEXT, NO_VAULT_TEXT } from '../src/autofill/AutofillApp';
import { AutofillSettings, NO_SYSTEM_SCREEN } from '../src/autofill/AutofillSettings';
import { autofill } from '../src/autofill/autofill';
import type { AutofillRequest } from '../src/autofill/model';
import { biometric } from '../src/services/biometricRuntime';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import Unlock from '../app/(auth)/unlock';
import { router } from 'expo-router';
import { MemFs, testSodium } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));
jest.mock('../src/services/biometricRuntime', () => ({
  biometric: { isEnabled: jest.fn(), label: () => 'Войти по отпечатку', unlock: jest.fn(), disable: jest.fn() },
}));
jest.mock('../src/autofill/autofill', () => ({
  autofill: { state: jest.fn(), requestEnable: jest.fn(), disable: jest.fn(), isFilling: jest.fn(), fill: jest.fn(), cancel: jest.fn() },
}));

const native = autofill as jest.Mocked<typeof autofill>;
const bio = biometric as jest.Mocked<typeof biometric>;
const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'correct horse battery staple';
const site: AutofillRequest = { requestId: 'r1', packageName: 'com.android.chrome', webDomain: 'github.com', webScheme: 'https', hasUsername: true, hasPassword: true, hasCode: false };
const app: AutofillRequest = { ...site, packageName: 'com.github.android', webDomain: null, webScheme: null };
let vault: Vault;

beforeEach(async () => {
  jest.clearAllMocks();
  native.fill.mockResolvedValue(true);
  native.cancel.mockResolvedValue(undefined);
  native.isFilling.mockReturnValue(true);
  bio.isEnabled.mockResolvedValue(false);
  const sodium = await testSodium();
  (jest.requireMock('../src/services/sodium') as { getSodium: jest.Mock }).getSodium.mockResolvedValue(sodium);
  vault = Vault.create(sodium, PW, KDF);
  vault.add({ title: 'GitHub', username: 'shuhrat', password: 'gh-pass', url: 'https://github.com' });
  vault.add({ title: 'Банк', username: '+992900', password: 'bank-pass', url: 'https://bank.example' });
  vault.add({ title: 'Пустая', url: 'https://gist.github.com' });
  defaultDeps.files = new LocalVaultStore(new MemFs());
  await defaultDeps.files.write(vault.save());
  act(() => { useVaultStore.setState({ vault, rev: 1, busy: false }); });
});

test('сайт: подходящая запись отдельно, заполняется по нажатию; сама — никогда', async () => {
  render(<AutofillWindow request={site} />);
  expect(screen.getByText('https://github.com')).toBeTruthy();
  expect(screen.getByText('Для этого сайта')).toBeTruthy();
  expect(native.fill).not.toHaveBeenCalled();
  expect(screen.queryByText('gh-pass')).toBeNull();
  await act(async () => { fireEvent.press(screen.getByLabelText('GitHub')); });
  expect(native.fill).toHaveBeenCalledTimes(1);
  expect(native.fill).toHaveBeenCalledWith('r1', 'shuhrat', 'gh-pass', '');
});

test('запись другого сайта — сначала вопрос с обоими адресами', async () => {
  render(<AutofillWindow request={site} />);
  fireEvent.press(screen.getByLabelText('Банк'));
  expect(native.fill).not.toHaveBeenCalled();
  expect(screen.getByText(/https:\/\/bank\.example.*https:\/\/github\.com/)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByLabelText('Заполнить')); });
  expect(native.fill).toHaveBeenCalledWith('r1', '+992900', 'bank-pass', '');
});

test('приложение: видно имя пакета и предупреждение, подходящих нет, вопрос — всегда', async () => {
  render(<AutofillWindow request={app} />);
  expect(screen.getByText('com.github.android')).toBeTruthy();
  expect(screen.getByText(APP_WARNING)).toBeTruthy();
  expect(screen.queryByText('Для этого сайта')).toBeNull();
  fireEvent.press(screen.getByLabelText('GitHub'));
  expect(native.fill).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Не заполнять'));
  expect(native.cancel).toHaveBeenCalledWith('r1');
  await act(async () => { fireEvent.press(screen.getByLabelText('Заполнить')); });
  expect(native.fill).toHaveBeenCalledTimes(1);
});

test('системе уходит только то, для чего есть поле', async () => {
  render(<AutofillWindow request={{ ...site, hasPassword: false }} />);
  await act(async () => { fireEvent.press(screen.getByLabelText('GitHub')); });
  expect(native.fill).toHaveBeenCalledWith('r1', 'shuhrat', '', '');
  fireEvent.press(screen.getByLabelText('Пустая'));
  expect(screen.getByText(EMPTY_ENTRY_TEXT)).toBeTruthy();
  expect(native.fill).toHaveBeenCalledTimes(1);
});

describe('поле одноразового кода', () => {
  // Ключ и время из RFC 6238, приложение B (SHA-1): 59 с → 94287082, последние шесть цифр — 287082.
  const totp = 'otpauth://totp/Sanduq?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const code: AutofillRequest = { ...site, hasUsername: false, hasPassword: false, hasCode: true };
  afterEach(() => jest.restoreAllMocks());

  test('уходит только код на момент нажатия; записи без TOTP не показываем', async () => {
    vault.add({ title: 'GitHub 2FA', username: 'shuhrat', password: 'gh-2fa-pass', url: 'https://github.com', totp });
    render(<AutofillWindow request={code} />);
    expect(screen.queryByLabelText('GitHub')).toBeNull();
    jest.spyOn(Date, 'now').mockReturnValue(59_000);
    await act(async () => { fireEvent.press(screen.getByLabelText('GitHub 2FA')); });
    expect(native.fill.mock.calls).toEqual([['r1', '', '', '287082']]);
  });

  test('код другого сайта — сначала вопрос; после него код свежий', async () => {
    vault.add({ title: 'Почта', url: 'https://mail.example', totp });
    render(<AutofillWindow request={code} />);
    fireEvent.press(screen.getByLabelText('Почта'));
    expect(native.fill).not.toHaveBeenCalled();
    jest.spyOn(Date, 'now').mockReturnValue(59_000);
    await act(async () => { fireEvent.press(screen.getByLabelText('Заполнить')); });
    expect(native.fill.mock.calls).toEqual([['r1', '', '', '287082']]);
  });

  test('ни одной записи с TOTP — говорим, где его добавить', () => {
    render(<AutofillWindow request={code} />);
    expect(screen.getByText(NO_CODES_TEXT)).toBeTruthy();
  });
});

test('запрос устарел — говорим об этом', async () => {
  native.fill.mockResolvedValue(false);
  render(<AutofillWindow request={site} />);
  await act(async () => { fireEvent.press(screen.getByLabelText('GitHub')); });
  expect(screen.getByText(FILL_FAILED_TEXT)).toBeTruthy();
});

test('поиск по всему хранилищу', () => {
  render(<AutofillWindow request={site} />);
  fireEvent.changeText(screen.getByLabelText('Поиск'), 'банк');
  expect(screen.getByLabelText('Банк')).toBeTruthy();
  expect(screen.queryByLabelText('GitHub')).toBeNull();
});

test('заблокировано: ни одной записи до мастер-пароля, без «Забыли пароль?»; блокировка закрывает список', async () => {
  act(() => { useVaultStore.setState({ vault: null }); });
  jest.spyOn(LocalVaultStore.prototype, 'hasVault').mockResolvedValue(true);
  render(<AutofillWindow request={site} />);
  await screen.findByText('Хранилище заблокировано');
  expect(screen.getByText('Чтобы заполнить поля: https://github.com')).toBeTruthy();
  expect(screen.queryByText('GitHub')).toBeNull();
  expect(screen.queryByLabelText('Забыли пароль?')).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Мастер-пароль'), PW);
  await act(async () => { fireEvent.press(screen.getByLabelText('Открыть')); });
  await waitFor(() => expect(screen.getByLabelText('GitHub')).toBeTruthy());
  expect(native.fill).not.toHaveBeenCalled();
  act(() => { useVaultStore.getState().lock(); });
  expect(screen.queryByText('GitHub')).toBeNull();
});

test('хранилища на телефоне нет — объясняем, а не показываем вход', async () => {
  act(() => { useVaultStore.setState({ vault: null }); });
  jest.spyOn(LocalVaultStore.prototype, 'hasVault').mockResolvedValue(false);
  render(<AutofillWindow request={site} />);
  expect(await screen.findByText(NO_VAULT_TEXT)).toBeTruthy();
});

describe('экран входа приложения под окном', () => {
  test('биометрию не запрашивает, а когда хранилище открыли в окне — уходит в него', async () => {
    act(() => { useVaultStore.setState({ vault: null }); });
    bio.isEnabled.mockResolvedValue(true);
    render(<Unlock />);
    expect(await screen.findByLabelText('Войти по отпечатку')).toBeTruthy();
    expect(bio.unlock).not.toHaveBeenCalled();
    act(() => { useVaultStore.setState({ vault }); });
    expect(router.replace).toHaveBeenCalledWith('/vault');
  });

  test('без окна автозаполнения запрос биометрии — сразу', async () => {
    act(() => { useVaultStore.setState({ vault: null }); });
    native.isFilling.mockReturnValue(false);
    bio.isEnabled.mockResolvedValue(true);
    bio.unlock.mockResolvedValue({ ok: false, reason: 'canceled' });
    render(<Unlock />);
    await waitFor(() => expect(bio.unlock).toHaveBeenCalledTimes(1));
  });
});

describe('Настройки', () => {
  test('не поддерживается — переключателя нет', () => {
    native.state.mockReturnValue('unsupported');
    render(<AutofillSettings />);
    expect(screen.queryByLabelText('Автозаполнение')).toBeNull();
  });

  test('включение — системный экран, выключение — сразу; нет экрана — подсказка', async () => {
    native.state.mockReturnValue('off');
    native.requestEnable.mockResolvedValue(false);
    render(<AutofillSettings />);
    await act(async () => { fireEvent.press(screen.getByLabelText('Автозаполнение')); });
    expect(screen.getByText(NO_SYSTEM_SCREEN)).toBeTruthy();
    native.requestEnable.mockImplementation(async () => { native.state.mockReturnValue('on'); return true; });
    await act(async () => { fireEvent.press(screen.getByLabelText('Автозаполнение')); });
    expect(screen.getByText('Включено: Sanduq выбран в системе')).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByLabelText('Автозаполнение')); });
    expect(native.disable).toHaveBeenCalledTimes(1);
  });
});
