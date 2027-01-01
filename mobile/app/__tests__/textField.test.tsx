// Поля ввода пользуются системным меню правки (долгое нажатие): своего листа «Вырезать / Копировать / Вставить» нет.
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Field, MasterPasswordField } from '../src/ui/components';
import { SearchField } from '../src/ui/SearchField';

test('системное меню не скрыто, долгое нажатие не перехвачено', () => {
  render(<>
    <Field label="Логин" value="me" />
    <MasterPasswordField label="Мастер-пароль" value="x" />
    <SearchField value="почта" onChange={jest.fn()} placeholder="Поиск" />
  </>);
  for (const label of ['Логин', 'Мастер-пароль', 'Поиск']) {
    const field = screen.getByLabelText(label);
    expect(field.props.contextMenuHidden).toBeFalsy();
    expect(field.props.onPressIn).toBeUndefined();
  }
  // Скрытый пароль система копировать не даёт, пока поле остаётся скрытым.
  expect(screen.getByLabelText('Мастер-пароль').props.secureTextEntry).toBe(true);
});
