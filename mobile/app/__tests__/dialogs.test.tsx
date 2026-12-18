import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DialogHost, useDialogs } from '../src/ui/Dialogs';
import { Toast, confirmDialog } from '../src/ui/widgets';
import { PortalHost, SheetFrame } from '../src/ui/motion';

describe('хост диалогов', () => {
  afterEach(() => useDialogs.setState({ request: null, open: false }));

  test('подтверждение выполняет действие и закрывает лист', () => {
    const onConfirm = jest.fn();
    render(<DialogHost />);
    act(() => confirmDialog('Удалить «Банк»?', 'Текст', 'Удалить', onConfirm));
    expect(screen.getAllByText('Удалить «Банк»?')).toHaveLength(1);
    fireEvent.press(screen.getByLabelText('Удалить'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(useDialogs.getState().open).toBe(false);
  });

  test('уход хоста (блокировка) стирает запрос из памяти', () => {
    const view = render(<DialogHost />);
    act(() => confirmDialog('Удалить «Банк»?', 'Текст', 'Удалить', jest.fn()));
    view.unmount();
    expect(useDialogs.getState()).toMatchObject({ request: null, open: false });
  });

  test('новый запрос вытесняет открытый и сообщает ему о закрытии', () => {
    const onDismiss = jest.fn();
    useDialogs.getState().show({ title: 'Первый', layout: 'buttons', actions: [], onDismiss });
    confirmDialog('Второй', 'Текст', 'Да', jest.fn());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('слои (motion)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const Layer = ({ visible }: { visible: boolean }) => (
    <PortalHost>
      <Text>Экран</Text>
      <SheetFrame visible={visible} onClose={() => undefined} overlay="transparent"><Text>Лист</Text></SheetFrame>
    </PortalHost>
  );

  test('лист рисуется в слое над экраном и уходит после анимации закрытия', () => {
    const view = render(<Layer visible />);
    expect(screen.getByText('Лист')).toBeTruthy();
    view.rerender(<Layer visible={false} />);
    expect(screen.getByText('Лист')).toBeTruthy();   // ещё уезжает
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.queryByText('Лист')).toBeNull();
  });

  test('открыли снова, пока лист уезжал, — он остаётся', () => {
    const view = render(<Layer visible />);
    view.rerender(<Layer visible={false} />);
    view.rerender(<Layer visible />);
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText('Лист')).toBeTruthy();
  });
});

describe('доступность слоёв', () => {
  test('под открытым листом экран скрыт от скринридера, тост — нет', () => {
    const view = render(
      <PortalHost>
        <Text>Экран</Text>
        <Toast text="Скопировано" />
      </PortalHost>,
    );
    expect(screen.getByText('Экран')).toBeTruthy();   // тост не модальный
    view.rerender(
      <PortalHost>
        <Text>Экран</Text>
        <Toast text="Скопировано" />
        <SheetFrame visible onClose={() => undefined} overlay="transparent"><Text>Лист</Text></SheetFrame>
      </PortalHost>,
    );
    expect(screen.queryByText('Экран')).toBeNull();
    expect(screen.queryByText('Скопировано')).toBeNull();
    expect(screen.getByText('Лист')).toBeTruthy();
  });
});
