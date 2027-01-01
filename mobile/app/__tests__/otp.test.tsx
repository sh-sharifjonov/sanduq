// Вкладка «Коды» и добавление кодов 2FA (ADR 0016). Камера — заглушка, хранилище и разбор QR-кодов настоящие.
import React from 'react';
import { PermissionsAndroid, StyleSheet, TextInput } from 'react-native';
import * as ExpoClipboard from 'expo-clipboard';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { secretClipboard } from '../src/services/clipboard';
import { useUiStore } from '../src/store/uiStore';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { CodesView } from '../src/ui/CodesView';
import { DialogHost } from '../src/ui/Dialogs';
import { OtpAddPage } from '../src/ui/OtpAdd';
import { VaultTabs } from '../src/ui/VaultTabs';
import { barTop } from '../src/ui/motion';
import {
  CAMERA_FAILED, CODES_EMPTY, ENTER_KEY, GOOGLE_ACCOUNT_WARNING, KEEP_OLD_TEXT, NOT_APPLIED_TEXT, NO_CAMERA_ACCESS, PASTE_EMPTY, PASTE_LABEL, SCAN_GOOGLE, SLOW_HINT_GOOGLE, SLOW_MS, partsText, skippedText,
} from '../src/ui/otpText';
import { testSodium } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));
jest.mock('../modules/sanduq-qr', () => ({ QrScanner: (p: object) => require('react').createElement('QrScanner', { ...p, testID: 'camera' }) }));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
// Ключ RFC 6238 (SHA-1): в 59 с код 287082.
const TOTP = 'otpauth://totp/Sanduq?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const site = (issuer: string, name: string, secret = 'JBSWY3DPEHPK3PXP') => `otpauth://totp/${issuer}:${name}?secret=${secret}&issuer=${issuer}`;

// Минимальный кодировщик экспорта: короткие поля, один байт на длину.
const field = (no: number, b: Buffer) => Buffer.concat([Buffer.from([no * 8 + 2, b.length]), b]);
const num = (no: number, v: number) => Buffer.from([no * 8, v]);
const account = (issuer: string, name: string, key: string, type = 2) =>
  field(1, Buffer.concat([field(1, Buffer.from(key)), field(2, Buffer.from(name)), field(3, Buffer.from(issuer)), num(6, type)]));
const exported = (accounts: Buffer[], index = 0, count = 1) =>
  `otpauth-migration://offline?data=${encodeURIComponent(Buffer.concat([...accounts, num(3, count), num(4, index), num(5, 7)]).toString('base64'))}`;

let vault: Vault;
let permission: jest.SpyInstance;
const saveLocal = jest.fn(async (_v: Vault) => undefined);
const press = (label: string) => act(async () => { fireEvent.press(screen.getByLabelText(label)); });
const scan = (text: string) => act(async () => { fireEvent(screen.getByTestId('camera'), 'code', { nativeEvent: { text } }); });
const open = async (source: 'site' | 'google' = 'google') => {
  render(<><OtpAddPage source={source} /><DialogHost /></>);
  await act(async () => undefined);
};

beforeEach(async () => {
  jest.restoreAllMocks();
  saveLocal.mockClear();
  defaultDeps.saveLocal = saveLocal;
  permission = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');
  vault = Vault.create(await testSodium(), 'pw', KDF);
  act(() => { useUiStore.getState().reset(); useVaultStore.setState({ vault, rev: 1, busy: false }); });
});
afterEach(() => { act(() => { useVaultStore.setState({ vault: null }); }); });

describe('вкладка «Коды»', () => {
  test('только записи с кодом; кнопка копирует код на этот момент, а не показанный раньше', async () => {
    vault.add({ title: 'Без кода' });
    const e = vault.add({ title: 'GitHub', username: 'me', totp: TOTP });
    const copy = jest.spyOn(secretClipboard, 'copy').mockResolvedValue(undefined);
    const now = jest.spyOn(Date, 'now').mockReturnValue(20_000_000_000_000);
    render(<CodesView />);
    expect(screen.queryByText('Без кода')).toBeNull();
    expect(screen.getByTestId(`code-${e.id}`)).toHaveTextContent('353 130');
    now.mockReturnValue(59_000);
    await press('Копировать код: GitHub');
    expect(copy.mock.calls).toEqual([['287082']]);
    await press('GitHub');   // как на «Записях»: нажатие на строку открывает запись
    expect(useUiStore.getState().entryId).toBe(e.id);
  });

  test('поиск и нераспознанный ключ: копировать нечего', async () => {
    const copy = jest.spyOn(secretClipboard, 'copy').mockResolvedValue(undefined);
    vault.add({ title: 'GitHub', totp: TOTP });
    vault.add({ title: 'Банк', totp: 'мусор' });
    render(<CodesView />);
    fireEvent.changeText(screen.getByLabelText('Поиск'), 'банк');
    expect(screen.queryByText('GitHub')).toBeNull();
    expect(screen.getByText('TOTP не распознан')).toBeTruthy();
    await press('Копировать код: Банк');
    expect(copy).not.toHaveBeenCalled();
  });

  test('вид как у «Записей»: число кодов, замок, меню строки', async () => {
    vault.add({ title: 'A', totp: TOTP });
    vault.add({ title: 'B', totp: TOTP });
    render(<><CodesView /><DialogHost /></>);
    expect(screen.getByText('2 кода')).toBeTruthy();
    expect(screen.getByText('Все по алфавиту')).toBeTruthy();
    await act(async () => { fireEvent(screen.getByLabelText('A'), 'longPress'); });
    expect(screen.getByText('Изменить')).toBeTruthy();
    await press('Заблокировать');
    expect(useVaultStore.getState().vault).toBeNull();
  });

  test('«+» здесь добавляет код, а на «Записях» — запись', async () => {
    render(<><VaultTabs /><DialogHost /></>);
    expect(screen.getByLabelText('Новая запись')).toBeTruthy();
    await press('Коды');
    expect(screen.getByText(CODES_EMPTY)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getAllByLabelText('Добавить код').at(-1)!); });
    expect(screen.getByText(ENTER_KEY)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getAllByText(SCAN_GOOGLE).at(-1)!); await new Promise((r) => setTimeout(r, 400)); });
    expect(useUiStore.getState().otpAdd).toBe('google');
  });

  test('«+» стоит справа над панелью; на «Ещё» его нет', async () => {
    render(<VaultTabs />);
    const slot = StyleSheet.flatten(screen.getByTestId('add-slot').props.style);
    expect(slot.right).toBe(16);
    expect(slot.left).toBeUndefined();
    expect(slot.bottom).toBeGreaterThan(barTop(0));
    await press('Ещё');
    expect(screen.queryByTestId('add-slot')).toBeNull();
  });
});

describe('добавление', () => {
  test('перенос: подсказанная запись, новая, счётчик и код Google с предупреждением', async () => {
    const mine = vault.add({ title: 'GitHub', username: 'me', password: 'p' });
    await open();
    await scan(exported([account('GitHub', 'me', 'aaaaaaaaaa'), account('Google', 'me@gmail.com', 'bbbbbbbbbb'), account('Bank', 'x', 'cccccccccc', 1)]));
    expect(screen.getByText('Добавить в запись «GitHub · me»')).toBeTruthy();
    expect(screen.getByText('Новая запись')).toBeTruthy();
    expect(screen.getByText(skippedText.hotp)).toBeTruthy();
    expect(screen.getByText(GOOGLE_ACCOUNT_WARNING)).toBeTruthy();
    expect(vault.find(mine.id)!.totp).toBe('');
    await press('Добавить коды (2)');
    expect(screen.getByText('Добавлено кодов: 2.')).toBeTruthy();
    expect(screen.getByText(KEEP_OLD_TEXT)).toBeTruthy();
    expect([vault.find(mine.id)!.totp !== '', vault.find(mine.id)!.password]).toEqual([true, 'p']);
    expect(vault.entriesList.map((e) => e.title).sort()).toEqual(['GitHub', 'Google']);
    expect(saveLocal).toHaveBeenCalledTimes(1);
  });

  test('несколько QR-кодов: повтор кадра не считается, без остальных можно продолжить', async () => {
    await open();
    await scan(exported([account('A', 'a', 'aaaaaaaaaa')], 1, 3));
    await scan(exported([account('A', 'a', 'aaaaaaaaaa')], 1, 3));
    expect(screen.getByText(partsText(1, 3, [1, 3]))).toBeTruthy();
    await scan(exported([account('B', 'b', 'bbbbbbbbbb')], 0, 3));
    await press('Продолжить без остальных');
    expect(screen.getByLabelText('Добавить коды (2)')).toBeTruthy();
  });

  test('выбор другой записи, отказ от переноса, дубль', async () => {
    vault.add({ title: 'Есть', totp: site('Old', 'x') });
    const other = vault.add({ title: 'Почта' });
    await open('site');
    await scan(site('Mail', 'me', 'GEZDGNBVGY3TQOJQ'));
    await press('Mail · me');
    expect(screen.queryByLabelText('Добавить в запись: Есть')).toBeNull();   // там уже есть код
    await press('Не переносить');
    expect(screen.getByLabelText('Добавить коды (0)').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await press('Mail · me');
    await press('Добавить в запись: Почта');
    await press('Добавить коды (1)');
    expect(vault.find(other.id)!.totp).toContain('GEZDGNBVGY3TQOJQ');
    screen.unmount();
    await open('site');
    await scan(site('New', 'name'));
    expect(screen.getByText('Уже есть в записи «Есть»')).toBeTruthy();
  });

  test('запись изменилась до сохранения: чужой код цел, об этом сказано', async () => {
    const e = vault.add({ title: 'Mail', username: 'me' });
    await open('site');
    await scan(site('Mail', 'me'));
    vault.update({ ...e, totp: TOTP });   // пришло с синхронизацией
    await press('Добавить коды (1)');
    expect(vault.find(e.id)!.totp).toBe(TOTP);
    expect(screen.getByText(`${NOT_APPLIED_TEXT}: Mail · me.`)).toBeTruthy();
  });

  test('чужой QR-код — ошибка, камера остаётся; камера не запустилась — кнопка повтора', async () => {
    await open();
    await scan('https://example.com');
    expect(screen.getByText('Это не QR-код для входа в два шага.')).toBeTruthy();
    await act(async () => { fireEvent(screen.getByTestId('camera'), 'failure'); });
    expect(screen.getByText(CAMERA_FAILED)).toBeTruthy();
    await press('Попробовать снова');
    expect(screen.getByTestId('camera')).toBeTruthy();
  });

  test('долго не читается — подсказка; прочитали часть экспорта — подсказка уходит', async () => {
    jest.useFakeTimers();
    try {
      await open();
      await act(async () => { jest.advanceTimersByTime(SLOW_MS - 1); });
      expect(screen.queryByText(SLOW_HINT_GOOGLE)).toBeNull();
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(screen.getByText(SLOW_HINT_GOOGLE)).toBeTruthy();
      await scan(exported([account('A', 'a', 'aaaaaaaaaa')], 0, 2));
      expect(screen.queryByText(SLOW_HINT_GOOGLE)).toBeNull();
    } finally { jest.useRealTimers(); }
  });

  test('без доступа к камере — ссылка из буфера; поля ввода нет', async () => {
    permission.mockResolvedValue('never_ask_again');
    await open();
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(screen.getByText(NO_CAMERA_ACCESS)).toBeTruthy();
    expect(screen.UNSAFE_queryAllByType(TextInput)).toHaveLength(0);
    const buffer = jest.spyOn(ExpoClipboard, 'getStringAsync').mockResolvedValue('просто текст');
    await press(PASTE_LABEL);
    expect(screen.getByText(PASTE_EMPTY)).toBeTruthy();
    buffer.mockResolvedValue(site('Mail', 'me'));
    await press(PASTE_LABEL);
    expect(screen.getByText('Mail · me')).toBeTruthy();
  });
});
