import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { createClipboardApi, CLIPBOARD_CLEAR_MS } from '../src/services/clipboard';
import { buildSupportLines } from '../src/services/supportInfo';
import { screenGuardSupportText, type ScreenGuard } from '../src/services/screenGuardCommon';
import { PrivacyCover } from '../src/ui/PrivacyCover';
import * as ExpoClipboard from 'expo-clipboard';

jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => ''), setStringAsync: jest.fn(async () => true) }));

const android: ScreenGuard = { blocksScreenshots: true, coversWhenInactive: false, enable: async () => undefined };
const ios: ScreenGuard = { blocksScreenshots: false, coversWhenInactive: true, enable: async () => undefined };

describe('буфер: метка «секрет»', () => {
  beforeEach(() => jest.clearAllMocks());

  test('с нативным модулем — пишет через него, срок = 30 с, expo-clipboard не трогаем', async () => {
    const native = { setSensitiveStringAsync: jest.fn(async () => undefined) };
    await createClipboardApi(native).set('s3cret');
    expect(native.setSensitiveStringAsync).toHaveBeenCalledWith('s3cret', CLIPBOARD_CLEAR_MS);
    expect(ExpoClipboard.setStringAsync).not.toHaveBeenCalled();
  });

  test('без модуля (jest/Expo Go) — expo-clipboard', async () => {
    await createClipboardApi(null).set('s3cret');
    expect(ExpoClipboard.setStringAsync).toHaveBeenCalledWith('s3cret');
  });

  test('модуль упал — запасной expo-clipboard, пароль всё равно скопирован', async () => {
    const native = { setSensitiveStringAsync: jest.fn(async () => { throw new Error('boom'); }) };
    await createClipboardApi(native).set('s3cret');
    expect(ExpoClipboard.setStringAsync).toHaveBeenCalledWith('s3cret');
  });
});

describe('«что поддерживается»', () => {
  test('iOS честно говорит, что блокировка скриншотов невозможна', () => {
    expect(screenGuardSupportText(ios)).toMatch(/невозможна/);
    const lines = buildSupportLines({ guard: ios, sensitiveClipboard: true, biometricAvailable: true, autofill: false, qrScanner: false, os: 'ios' });
    expect(lines.find((l) => l.title === 'Скриншоты')!.text).toMatch(/iOS невозможна/);
    expect(lines.find((l) => l.title === 'Буфер обмена')!.text).toMatch(/localOnly/);
    expect(lines.find((l) => l.title === 'Автозаполнение')!.text).toMatch(/На iOS не поддерживается/);
  });

  test('Android: скриншоты заблокированы, буфер IS_SENSITIVE', () => {
    const lines = buildSupportLines({ guard: android, sensitiveClipboard: true, biometricAvailable: false, autofill: true, qrScanner: true, os: 'android' });
    expect(lines.find((l) => l.title === 'Скриншоты')!.text).toMatch(/заблокированы/);
    expect(lines.find((l) => l.title === 'Буфер обмена')!.text).toMatch(/Android 13/);
    expect(lines.find((l) => l.title === 'Биометрия')!.text).toMatch(/Недоступна/);
    expect(lines.find((l) => l.title === 'Автозаполнение')!.text).toMatch(/только выбранную вами запись/);
  });

  test('без нативного модуля — явная оговорка, не тихое отключение', () => {
    const lines = buildSupportLines({ guard: android, sensitiveClipboard: false, biometricAvailable: true, autofill: false, qrScanner: false, os: 'android' });
    expect(lines.find((l) => l.title === 'Буфер обмена')!.text).toMatch(/недоступна в этой сборке/);
    expect(lines.find((l) => l.title === 'Автозаполнение')!.text).toMatch(/нужен Android 8/);
  });
});

describe('заглушка приватности (iOS)', () => {
  function fakeAppState(initial: string) {
    let listener: (s: string) => void = () => undefined;
    return {
      currentState: initial,
      addEventListener: (_: 'change', l: (s: string) => void) => { listener = l; return { remove: jest.fn() }; },
      emit: (s: string) => act(() => listener(s)),
    };
  }

  test('показывается при inactive/background и скрывается при active', () => {
    const rn = jest.requireActual('react-native');
    const fake = fakeAppState('active');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    render(<PrivacyCover guard={ios} />);
    expect(screen.queryByTestId('privacy-cover', { hidden: true })).toBeNull();
    fake.emit('inactive');
    expect(screen.getByTestId('privacy-cover', { hidden: true })).toBeTruthy();
    fake.emit('active');
    expect(screen.queryByTestId('privacy-cover', { hidden: true })).toBeNull();
    fake.emit('background');
    expect(screen.getByTestId('privacy-cover', { hidden: true })).toBeTruthy();
  });

  test('на Android (guard без overlay) заглушки нет', () => {
    const rn = jest.requireActual('react-native');
    const fake = fakeAppState('active');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    render(<PrivacyCover guard={android} />);
    fake.emit('background');
    expect(screen.queryByTestId('privacy-cover', { hidden: true })).toBeNull();
  });
});
