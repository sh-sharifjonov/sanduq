import React from 'react';
import { Alert, Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../core/src/sanduq';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { useUiStore } from '../src/store/uiStore';
import { useRecents } from '../src/store/recentsStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { HomeScreen } from '../src/ui/HomeScreen';
import { EntryView, HIDDEN_PASSWORD } from '../src/ui/EntryView';
import { EntryEditor } from '../src/ui/EntryEditor';
import { GeneratorPanel } from '../src/ui/GeneratorPanel';
import { SettingsView } from '../src/ui/SettingsView';
import { FolderPicker } from '../src/ui/FolderPicker';
import { router } from 'expo-router';
import { MemFs, testSodium } from './helpers';

const mockRouter = router as unknown as Record<'push' | 'back' | 'replace' | 'navigate', jest.Mock>;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));
const mockClipboard = jest.fn();
jest.mock('../src/services/clipboard', () => ({
  ...jest.requireActual('../src/services/clipboard'),
  secretClipboard: { copy: (...a: unknown[]) => mockClipboard(...a) },
}));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
let vault: Vault;
let ids: { work: string; dev: string; gh: string; bank: string };

beforeEach(async () => {
  jest.clearAllMocks();
  useRecents.setState({ ids: [], loaded: true });
  const sodium = await testSodium();
  (jest.requireMock('../src/services/sodium') as { getSodium: jest.Mock }).getSodium.mockResolvedValue(sodium);
  defaultDeps.files = new LocalVaultStore(new MemFs());
  vault = Vault.create(sodium, 'correct horse battery staple', KDF);
  const work = vault.addFolder('Работа');
  const dev = vault.addFolder('Разработка', work.id);
  const gh = vault.add({ title: 'GitHub', username: 'shuhrat', password: 'hunter2-secret', url: 'https://github.com', folderId: dev.id, tags: ['dev'] });
  const bank = vault.add({ title: 'Банк', username: '+992900', password: 'bank-pass', tags: ['2fa'] });
  ids = { work: work.id, dev: dev.id, gh: gh.id, bank: bank.id };
  act(() => { useVaultStore.setState({ vault, rev: 1 }); });
});

describe('главная', () => {
  test('чипы: «Все», корневая папка; записи всех папок в списке, подпапки скрыты до выбора', () => {
    render(<HomeScreen />);
    expect(screen.getByLabelText('Все папки')).toBeTruthy();
    expect(screen.getByLabelText('Папка Работа, записей: 1')).toBeTruthy();
    expect(screen.getByText('Банк')).toBeTruthy();
    expect(screen.getByText('GitHub')).toBeTruthy();
    expect(screen.queryByLabelText('Папка Разработка, записей: 1')).toBeNull();
  });

  test('чип папки фильтрует, открывает ряд подпапок и снимается повторным нажатием; экраны не открываются', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    expect(screen.queryByText('Банк')).toBeNull();
    expect(screen.getByText('GitHub')).toBeTruthy();
    expect(screen.getByLabelText('Папка Разработка, записей: 1')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    expect(screen.getByText('Банк')).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  test('поиск идёт по всему хранилищу поверх фильтра и показывает путь папки', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    fireEvent.changeText(screen.getByLabelText('Поиск'), 'банк');
    expect(screen.getByText('Банк')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Поиск'), 'git');
    expect(screen.getByText('GitHub')).toBeTruthy();
    expect(screen.getByText('Работа › Разработка')).toBeTruthy();
    expect(screen.queryByText('Банк')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Поиск'), 'нет такого');
    expect(screen.getByText('Ничего не найдено.')).toBeTruthy();
  });

  test('копирование пароля одним касанием — через буфер с автоочисткой, пароль не показывается', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Копировать пароль: Банк'));
    expect(mockClipboard).toHaveBeenCalledWith('bank-pass');
    expect(screen.getByText(/очистится через 30 с/)).toBeTruthy();
    expect(screen.queryByText('bank-pass')).toBeNull();
  });

  test('«+» открывает создание записи (в выбранной папке), аватар — настройки', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Новая запись'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/vault/entry/edit', params: {} });
    fireEvent.press(screen.getByLabelText('Настройки'));
    expect(mockRouter.push).toHaveBeenCalledWith('/vault/settings');
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    fireEvent.press(screen.getByLabelText('Новая запись'));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/vault/entry/edit', params: { folderId: ids.work } });
  });

  test('открытие и копирование поднимают запись в «Недавние» (только id)', async () => {
    render(<HomeScreen />);
    expect(screen.queryByText('Недавние')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByLabelText('Банк')); });
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/vault/entry/[id]', params: { id: ids.bank } });
    expect(useRecents.getState().ids).toEqual([ids.bank]);
    await act(async () => { fireEvent.press(screen.getByLabelText('Копировать пароль: GitHub')); });
    expect(useRecents.getState().ids).toEqual([ids.gh, ids.bank]);
    expect(screen.getByText('Недавние')).toBeTruthy();
    expect(screen.getByLabelText('Недавняя запись GitHub')).toBeTruthy();
  });

  test('долгое нажатие на запись: «Изменить / Переместить / Удалить»', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<HomeScreen />);
    fireEvent(screen.getByLabelText('Банк'), 'longPress');
    expect(alert.mock.calls[0][2]!.map((b) => b.text)).toEqual(expect.arrayContaining(['Изменить', 'Переместить', 'Удалить']));
    alert.mockRestore();
  });

  test('«＋» в ряду чипов создаёт папку', async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Новая папка'));
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Серверы');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await waitFor(() => expect(vault.folderTree.map((n) => n.folder.name)).toContain('Серверы'));
  });

  test('меню чипа → «Новая подпапка» создаёт вложенную папку', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<HomeScreen />);
    fireEvent(screen.getByLabelText('Папка Работа, записей: 1'), 'longPress');
    act(() => { alert.mock.calls[0][2]!.find((b) => b.text === 'Новая подпапка')!.onPress!(); });
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Серверы');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await waitFor(() => expect(vault.folderTree[0].children.map((n) => n.folder.name)).toContain('Серверы'));
    alert.mockRestore();
  });

  test('меню чипа → «Переименовать»', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<HomeScreen />);
    fireEvent(screen.getByLabelText('Папка Работа, записей: 1'), 'longPress');
    act(() => { alert.mock.calls[0][2]!.find((b) => b.text === 'Переименовать')!.onPress!(); });
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Офис');
    await act(async () => { fireEvent.press(screen.getByText('Переименовать')); });
    await waitFor(() => expect(vault.folderTree[0].folder.name).toBe('Офис'));
    alert.mockRestore();
  });

  test('удаление папки: подтверждение называет, куда переедут записи; после — записи у родителя, фильтр сброшен на «Все»', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    fireEvent.press(screen.getByLabelText('Папка Разработка, записей: 1'));
    expect(screen.queryByText('Банк')).toBeNull();
    fireEvent(screen.getByLabelText('Папка Разработка, записей: 1'), 'longPress');
    alert.mock.calls[0][2]!.find((b) => b.text === 'Удалить')!.onPress!();
    expect(alert.mock.calls[1][0]).toBe('Удалить папку «Разработка»?');
    expect(alert.mock.calls[1][1]).toContain('«Работа»');
    await act(async () => { await alert.mock.calls[1][2]!.find((b) => b.text === 'Удалить')!.onPress!(); });
    expect(vault.find(ids.gh)!.folderId).toBe(ids.dev);                                   // в файле ссылка прежняя…
    expect(vault.entriesIn(ids.work, false).map((e) => e.id)).toEqual([ids.gh]);          // …эффективно — у «Работа»
    expect(screen.getByText('Банк')).toBeTruthy();
    alert.mockRestore();
  });
});

describe('просмотр записи', () => {
  test('пароль скрыт, «показать» раскрывает, копирование идёт через буфер', () => {
    render(<EntryView id={ids.gh} />);
    expect(screen.getByTestId('password-value').props.children).toBe(HIDDEN_PASSWORD);
    expect(screen.queryByText('hunter2-secret')).toBeNull();
    fireEvent.press(screen.getByLabelText('Показать пароль'));
    expect(screen.getByText('hunter2-secret')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Копировать пароль'));
    expect(mockClipboard).toHaveBeenCalledWith('hunter2-secret');
    expect(screen.getByText('Работа › Разработка')).toBeTruthy();
  });

  test('касание поля копирует его; «Копировать логин»; «Открыть сайт» открывает https', () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    render(<EntryView id={ids.gh} />);
    fireEvent.press(screen.getByLabelText('Копировать поле «Логин»'));
    expect(mockClipboard).toHaveBeenLastCalledWith('shuhrat');
    fireEvent.press(screen.getByLabelText('Копировать поле «Пароль»'));
    expect(mockClipboard).toHaveBeenLastCalledWith('hunter2-secret');
    fireEvent.press(screen.getByLabelText('Копировать логин'));
    expect(mockClipboard).toHaveBeenLastCalledWith('shuhrat');
    fireEvent.press(screen.getByLabelText('Открыть сайт'));
    expect(open).toHaveBeenCalledWith('https://github.com');
    fireEvent.press(screen.getByLabelText('Изменить'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/vault/entry/edit', params: { id: ids.gh } });
    open.mockRestore();
  });

  test('без сайта «Открыть сайт» недоступно; есть индикатор надёжности', () => {
    render(<EntryView id={ids.bank} />);
    expect(screen.getByLabelText('Открыть сайт').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText(/Надёжность пароля/)).toBeTruthy();
  });
});

describe('редактор', () => {
  test('без названия «Сохранить» недоступно', () => {
    render(<EntryEditor />);
    fireEvent.press(screen.getByText('Сохранить'));
    expect(vault.entriesList).toHaveLength(2);
  });

  test('создание в текущей папке: запись сохраняется, экран закрывается', async () => {
    render(<EntryEditor folder={ids.work} />);
    fireEvent.changeText(screen.getByLabelText('Название *'), 'Новая');
    fireEvent.changeText(screen.getByLabelText('Теги (через запятую)'), 'Work, ');
    await act(async () => { fireEvent.press(screen.getByText('Сохранить')); });
    const created = vault.entriesList.find((e) => e.title === 'Новая')!;
    expect(created.folderId).toBe(ids.work);
    expect(created.tags).toEqual(['work']);
    expect(mockRouter.back).toHaveBeenCalled();
    expect(await defaultDeps.files.exists()).toBe(true);
  });

  test('правка существующей записи', async () => {
    render(<EntryEditor id={ids.bank} />);
    fireEvent.changeText(screen.getByLabelText('Логин'), 'new-login');
    await act(async () => { fireEvent.press(screen.getByText('Сохранить')); });
    expect(vault.find(ids.bank)!.username).toBe('new-login');
  });

  test('создание: пароль генерируется сразу (20 символов), «заново», длина и наборы', async () => {
    render(<EntryEditor />);
    const pw = () => screen.getByLabelText('Пароль').props.value as string;
    await waitFor(() => expect(pw()).toHaveLength(20));
    const first = pw();
    await act(async () => { fireEvent.press(screen.getByLabelText('Сгенерировать заново')); });
    await waitFor(() => expect(pw()).not.toBe(first));
    expect(pw()).toHaveLength(20);
    await act(async () => { fireEvent.press(screen.getByLabelText('Длиннее')); });
    await waitFor(() => expect(pw()).toHaveLength(21));
    await act(async () => { fireEvent.press(screen.getByLabelText('Набор A–Z')); });
    await act(async () => { fireEvent.press(screen.getByLabelText('Набор !@#')); });
    await act(async () => { fireEvent.press(screen.getByLabelText('Набор 0–9')); });
    await waitFor(() => expect(pw()).toMatch(/^[a-z]{21}$/));
    // последний набор выключить нельзя
    await act(async () => { fireEvent.press(screen.getByLabelText('Набор a–z')); });
    expect(pw()).toMatch(/^[a-z]{21}$/);
  });

  test('свой пароль не затирается автогенерацией; сохранение пишет его', async () => {
    render(<EntryEditor />);
    await waitFor(() => expect((screen.getByLabelText('Пароль').props.value as string).length).toBe(20));
    fireEvent.changeText(screen.getByLabelText('Пароль'), 'my-own-pass');
    fireEvent.changeText(screen.getByLabelText('Название *'), 'Свой');
    await act(async () => { fireEvent.press(screen.getByText('Сохранить')); });
    expect(vault.entriesList.find((e) => e.title === 'Свой')!.password).toBe('my-own-pass');
  });

  test('правка: пароль не перегенерируется сам', async () => {
    render(<EntryEditor id={ids.bank} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByLabelText('Пароль').props.value).toBe('bank-pass');
  });

  test('выбор папки идёт через модальный экран', () => {
    render(<EntryEditor folder={ids.work} />);
    fireEvent.press(screen.getByText('Работа'));
    expect(mockRouter.push).toHaveBeenCalledWith('/vault/pick-folder');
    expect(useUiStore.getState().folderPick!.selected).toBe(ids.work);
  });

  test('удаление — только с подтверждением', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<EntryEditor id={ids.bank} />);
    fireEvent.press(screen.getByText('Удалить запись'));
    expect(alert.mock.calls[0][0]).toBe('Удалить «Банк»?');
    expect(vault.find(ids.bank)).toBeDefined();
    await act(async () => { await alert.mock.calls[0][2]!.find((b) => b.text === 'Удалить')!.onPress!(); });
    expect(vault.find(ids.bank)).toBeUndefined();
    alert.mockRestore();
  });
});

describe('выбор папки', () => {
  test('новая папка создаётся внутри выбранной и выбирается', async () => {
    const onPick = jest.fn();
    act(() => { useUiStore.getState().requestFolderPick({ selected: ids.work, onPick }); });
    render(<FolderPicker />);
    fireEvent.press(screen.getByText(/Новая папка в «Работа»/));
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Банки');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await act(async () => { fireEvent.press(screen.getByText('Выбрать')); });
    const created = vault.folderTree[0].children.find((n) => n.folder.name === 'Банки')!;
    expect(onPick).toHaveBeenCalledWith(created.folder.id);
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe('генератор', () => {
  test('показывает пароль и энтропию; длина и наборы меняют результат', async () => {
    render(<GeneratorPanel />);
    await waitFor(() => expect(screen.getByLabelText('Сгенерированный пароль').props.children).toHaveLength(20));
    const bits20 = screen.getByTestId('entropy').props.children.join('');
    fireEvent.press(screen.getByLabelText('Длиннее'));
    await waitFor(() => expect(screen.getByLabelText('Сгенерированный пароль').props.children).toHaveLength(21));
    expect(screen.getByTestId('entropy').props.children.join('')).not.toBe(bits20);
    fireEvent.press(screen.getByLabelText('Набор !@#'));
    fireEvent.press(screen.getByLabelText('Набор 0–9'));
    fireEvent.press(screen.getByLabelText('Набор A–Z'));
    fireEvent.press(screen.getByLabelText('Набор a–z'));   // последний — остаётся включённым
    await waitFor(() => expect(screen.getByLabelText('Сгенерированный пароль').props.children).toMatch(/^[a-z]{21}$/));
  });

  test('копировать → буфер; «Использовать» отдаёт текущий пароль', async () => {
    const onUse = jest.fn();
    render(<GeneratorPanel onUse={onUse} />);
    await waitFor(() => expect(screen.getByLabelText('Сгенерированный пароль').props.children).toHaveLength(20));
    const pw = screen.getByLabelText('Сгенерированный пароль').props.children;
    fireEvent.press(screen.getByText('Копировать'));
    expect(mockClipboard).toHaveBeenCalledWith(pw);
    fireEvent.press(screen.getByText('Использовать'));
    expect(onUse).toHaveBeenCalledWith(pw);
  });

  test('на вкладке нет «Использовать»', async () => {
    render(<GeneratorPanel />);
    await waitFor(() => expect(screen.getByLabelText('Сгенерированный пароль').props.children).toHaveLength(20));
    expect(screen.queryByText('Использовать')).toBeNull();
  });
});

describe('настройки', () => {
  test('«Заблокировать»: vault заблокирован, store очищен, переход на старт', () => {
    render(<SettingsView />);
    fireEvent.press(screen.getByText('Заблокировать'));
    expect(useVaultStore.getState().vault).toBeNull();
    expect(vault.isLocked).toBe(true);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});
