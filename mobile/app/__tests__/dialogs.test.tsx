import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DialogHost, useDialogs } from '../src/ui/Dialogs';
import { confirmDialog } from '../src/ui/widgets';

describe('хосты диалогов (модальные экраны на iOS)', () => {
  afterEach(() => useDialogs.setState({ request: null, open: false, hosts: [] }));

  const Hosts = ({ modal }: { modal: boolean }) => <>{modal ? <DialogHost key="modal" /> : null}<DialogHost key="layout" /></>;

  test('лист рисует только один хост; подтверждение выполняет действие', () => {
    const onConfirm = jest.fn();
    const view = render(<Hosts modal={false} />);
    view.rerender(<Hosts modal />);
    expect(useDialogs.getState().hosts).toHaveLength(2);
    confirmDialog('Удалить «Банк»?', 'Текст', 'Удалить', onConfirm);
    view.rerender(<Hosts modal />);
    expect(screen.getAllByText('Удалить «Банк»?')).toHaveLength(1);
    fireEvent.press(screen.getByLabelText('Удалить'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test('с последним хостом (блокировка) запрос стирается из памяти', () => {
    const view = render(<Hosts modal />);
    confirmDialog('Удалить «Банк»?', 'Текст', 'Удалить', jest.fn());
    view.unmount();
    expect(useDialogs.getState()).toMatchObject({ request: null, open: false, hosts: [] });
  });

  test('новый запрос вытесняет открытый и сообщает ему о закрытии', () => {
    const onDismiss = jest.fn();
    useDialogs.getState().show({ title: 'Первый', layout: 'buttons', actions: [], onDismiss });
    confirmDialog('Второй', 'Текст', 'Да', jest.fn());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
