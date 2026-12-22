import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ExpoClipboard from 'expo-clipboard';
import { LONG_PRESS_MS, TextField } from '../src/ui/TextField';

jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => 'from-clipboard'), setStringAsync: jest.fn(async () => true) }));

const changes: string[] = [];
function Login({ secure }: { secure?: boolean }) {
  const [v, setV] = useState('hello world');
  return <TextField accessibilityLabel="field" value={v} secureTextEntry={secure} onChangeText={(x) => { changes.push(x); setV(x); }} />;
}
const field = () => screen.getByLabelText('field');
function longPress(sel?: { start: number; end: number }) {
  if (sel) fireEvent(field(), 'selectionChange', { nativeEvent: { selection: sel } });
  fireEvent(field(), 'pressIn');
  act(() => { jest.advanceTimersByTime(LONG_PRESS_MS); });
}
const shown = (label: string) => screen.queryByLabelText(label) !== null;

beforeEach(() => { jest.useFakeTimers(); changes.length = 0; jest.clearAllMocks(); });
afterEach(() => jest.useRealTimers());

describe('своё меню правки в поле', () => {
  test('системное меню скрыто; короткое нажатие меню не открывает', () => {
    render(<Login />);
    expect(field().props.contextMenuHidden).toBe(true);
    fireEvent(field(), 'pressIn');
    fireEvent(field(), 'pressOut');
    act(() => { jest.advanceTimersByTime(LONG_PRESS_MS); });
    expect(shown('Вставить')).toBe(false);
  });

  test('долгое нажатие: «Вставить» заменяет выделение', async () => {
    render(<Login />);
    longPress({ start: 6, end: 11 });
    for (const l of ['Вырезать', 'Копировать', 'Вставить', 'Выделить всё']) expect(shown(l)).toBe(true);
    await act(async () => { fireEvent.press(screen.getByLabelText('Вставить')); });
    expect(changes.at(-1)).toBe('hello from-clipboard');
  });

  test('«Вырезать» кладёт выделение в буфер и убирает его из поля', async () => {
    render(<Login />);
    longPress({ start: 0, end: 5 });
    await act(async () => { fireEvent.press(screen.getByLabelText('Вырезать')); });
    expect(ExpoClipboard.setStringAsync).toHaveBeenCalledWith('hello');
    expect(changes.at(-1)).toBe(' world');
  });

  test('скопированное из поля (например, показанный пароль) очищается через 30 с', async () => {
    render(<Login />);
    longPress({ start: 0, end: 5 });
    (ExpoClipboard.getStringAsync as jest.Mock).mockResolvedValueOnce('hello');
    await act(async () => { fireEvent.press(screen.getByLabelText('Копировать')); });
    expect(ExpoClipboard.setStringAsync).toHaveBeenLastCalledWith('hello');
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(ExpoClipboard.setStringAsync).toHaveBeenLastCalledWith('');
  });

  test('без выделения «Вырезать» и «Копировать» недоступны', () => {
    render(<Login />);
    longPress({ start: 3, end: 3 });
    expect(screen.getByLabelText('Копировать').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Вырезать').props.accessibilityState.disabled).toBe(true);
  });

  test('скрытый пароль: только «Вставить» и «Выделить всё»', () => {
    render(<Login secure />);
    longPress({ start: 0, end: 5 });
    expect(shown('Копировать')).toBe(false);
    expect(shown('Вырезать')).toBe(false);
    expect(shown('Вставить')).toBe(true);
  });

  test('скринридер: действие «Правка» открывает меню', () => {
    render(<Login />);
    fireEvent(field(), 'accessibilityAction', { nativeEvent: { actionName: 'editMenu' } });
    expect(shown('Вставить')).toBe(true);
  });
});
