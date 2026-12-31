import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { useUiStore } from '../src/store/uiStore';
import { useFavorites } from '../src/store/favoritesStore';
import { useSettings } from '../src/store/settingsStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { HomeScreen } from '../src/ui/HomeScreen';
import { VaultTabs } from '../src/ui/VaultTabs';
import { EntryView, HIDDEN_PASSWORD } from '../src/ui/EntryView';
import { WORDLIST_ATTRIBUTION } from '../../../packages/core/src/passphrase';
import { EntryEditor } from '../src/ui/EntryEditor';
import { SettingsView } from '../src/ui/SettingsView';
import { FolderPicker } from '../src/ui/FolderPicker';
import { DialogHost } from '../src/ui/Dialogs';
import { VaultLayers } from '../src/ui/VaultLayers';
import { TRASH_UPDATE_TEXT } from '../src/ui/Trash';
import { router } from 'expo-router';
import * as theme from '../src/ui/theme';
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
  useUiStore.getState().reset();
  useFavorites.setState({ ids: [], loaded: true });
  useSettings.setState({ themeMode: 'system', loaded: true });
  const sodium = await testSodium();
  (jest.requireMock('../src/services/sodium') as { getSodium: jest.Mock }).getSodium.mockResolvedValue(sodium);
  defaultDeps.files = new LocalVaultStore(new MemFs());
  vault = Vault.create(sodium, 'correct horse battery staple', KDF);
  const work = vault.addFolder('Работа');
  const dev = vault.addFolder('Разработка', work.id);
  const gh = vault.add({ title: 'GitHub', username: 'shuhrat', password: 'hunter2-secret', url: 'https://github.com', folderId: dev.id });
  const bank = vault.add({ title: 'Банк', username: '+992900', password: 'bank-pass' });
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

  test('замок в шапке блокирует хранилище и ведёт на старт', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Заблокировать'));
    expect(useVaultStore.getState().vault).toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  test('«+» создаёт запись в выбранной папке; «Ещё» и «Записи» сменяются на месте, без перехода', () => {
    render(<VaultTabs />);
    fireEvent.press(screen.getByLabelText('Новая запись'));
    expect(useUiStore.getState().editor).toEqual({});
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    fireEvent.press(screen.getByLabelText('Новая запись'));
    expect(useUiStore.getState().editor).toEqual({ folder: ids.work });
    fireEvent.press(screen.getByLabelText('Ещё'));
    expect(screen.getByText('Заблокировать')).toBeTruthy();   // «Ещё» на том же экране
    expect(screen.getByLabelText('Ещё').props.accessibilityState).toEqual({ selected: true });
    expect(mockRouter.push).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Записи'));
    expect(screen.getByText('Все по алфавиту')).toBeTruthy();
  });

  test('копирование (тост) не перерисовывает строки списка', () => {
    render(<HomeScreen />);
    const avatars = jest.spyOn(theme, 'avatarColor');
    fireEvent.press(screen.getByLabelText('Копировать пароль: GitHub'));
    expect(screen.getByText(/очистится через 30 с/)).toBeTruthy();
    expect(avatars).not.toHaveBeenCalled();
    avatars.mockRestore();
  });

  test('раздела «Недавние» нет: открытие и копирование не добавляют вторую строку', async () => {
    render(<HomeScreen />);
    await act(async () => { fireEvent.press(screen.getByLabelText('Банк')); });
    expect(useUiStore.getState().entryId).toBe(ids.bank);
    await act(async () => { fireEvent.press(screen.getByLabelText('Копировать пароль: GitHub')); });
    expect(screen.queryByText('Недавние')).toBeNull();
    expect(screen.getAllByLabelText('GitHub')).toHaveLength(1);
  });

  test('запись удалили на другом устройстве, пока открыт редактор: страницу можно закрыть', () => {
    act(() => { useUiStore.getState().openEditor({ id: ids.bank }); });
    render(<EntryEditor id={ids.bank} />);
    act(() => { vault.delete(ids.bank); useVaultStore.setState({ rev: 2 }); });
    expect(screen.getByText('Запись не найдена.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Закрыть'));
    expect(useUiStore.getState().editor).toBeNull();
  });

  test('долгое нажатие на запись: «Изменить / В избранное / Переместить / Удалить»', () => {
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent(screen.getByLabelText('Банк'), 'longPress');
    for (const text of ['Изменить', 'В избранное', 'Переместить', 'Удалить', 'Отмена']) expect(screen.getByLabelText(text)).toBeTruthy();
  });

  test('избранное: долгое нажатие добавляет, чип ★ фильтрует список', async () => {
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent(screen.getByLabelText('Банк'), 'longPress');
    await act(async () => { fireEvent.press(screen.getByLabelText('В избранное')); });
    expect(useFavorites.getState().ids).toEqual([ids.bank]);
    fireEvent.press(screen.getByLabelText('Избранное'));
    expect(screen.getByText('Банк')).toBeTruthy();
    expect(screen.queryByText('GitHub')).toBeNull();
    fireEvent.press(screen.getByLabelText('Избранное'));
    expect(screen.getByText('GitHub')).toBeTruthy();
  });

  test('«＋» в ряду чипов создаёт папку', async () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByLabelText('Новая папка'));
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Серверы');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await waitFor(() => expect(vault.folderTree.map((n) => n.folder.name)).toContain('Серверы'));
  });

  test('меню чипа → «Новая подпапка» создаёт вложенную папку', async () => {
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent(screen.getByLabelText('Папка Работа, записей: 1'), 'longPress');
    act(() => { fireEvent.press(screen.getByLabelText('Новая подпапка')); });
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Серверы');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await waitFor(() => expect(vault.folderTree[0].children.map((n) => n.folder.name)).toContain('Серверы'));
  });

  test('меню чипа → «Переименовать»', async () => {
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent(screen.getByLabelText('Папка Работа, записей: 1'), 'longPress');
    act(() => { fireEvent.press(screen.getByLabelText('Переименовать')); });
    await waitFor(() => expect(screen.queryByLabelText('Новая подпапка')).toBeNull(), { timeout: 5000 });   // меню уехало
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Офис');
    await act(async () => { fireEvent.press(screen.getByText('Переименовать')); });
    await waitFor(() => expect(vault.folderTree[0].folder.name).toBe('Офис'));
  });

  test('удаление папки: подтверждение называет, куда переедут записи; после — записи у родителя, фильтр сброшен на «Все»', async () => {
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent.press(screen.getByLabelText('Папка Работа, записей: 1'));
    fireEvent.press(screen.getByLabelText('Папка Разработка, записей: 1'));
    expect(screen.queryByText('Банк')).toBeNull();
    fireEvent(screen.getByLabelText('Папка Разработка, записей: 1'), 'longPress');
    act(() => { fireEvent.press(screen.getByLabelText('Удалить')); });
    expect(screen.getByText('Удалить папку «Разработка»?')).toBeTruthy();
    expect(screen.getByText(/«Работа»/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByLabelText('Удалить')); });
    expect(vault.find(ids.gh)!.folderId).toBe(ids.dev);                                   // в файле ссылка прежняя…
    expect(vault.entriesIn(ids.work, false).map((e) => e.id)).toEqual([ids.gh]);          // …эффективно — у «Работа»
    expect(screen.getByText('Банк')).toBeTruthy();
  });
});

describe('просмотр записи', () => {
  test('лист записи: путь в шапке; пароль скрыт, «показать» раскрывает, копирование идёт через буфер', () => {
    act(() => useUiStore.getState().openEntry(ids.gh));
    render(<VaultLayers />);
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
    expect(useUiStore.getState().editor).toEqual({ id: ids.gh });
    open.mockRestore();
  });

  test('без сайта строки «Сайт» нет; сводка «Изменено · … пароль, N символов»', () => {
    render(<EntryView id={ids.bank} />);
    expect(screen.queryByLabelText('Открыть сайт')).toBeNull();
    expect(screen.getByText(/^Изменено .* · (надёжный|средний|слабый) пароль, 9 символов$/)).toBeTruthy();
  });

  test('«Удалить» — с подтверждением; после удаления лист закрывается', async () => {
    act(() => useUiStore.getState().openEntry(ids.bank));
    render(<><VaultLayers /><DialogHost /></>);
    fireEvent.press(screen.getByText('Удалить'));
    expect(screen.getByText('Удалить «Банк»?')).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByLabelText('В корзину')); });
    expect(vault.find(ids.bank)).toBeUndefined();
    expect(vault.trashList.map((e) => e.id)).toEqual([ids.bank]);
    expect(useUiStore.getState().entryId).toBeNull();
  });
});

describe('редактор', () => {
  test('без названия «Сохранить» недоступно', () => {
    render(<EntryEditor />);
    fireEvent.press(screen.getByText('Сохранить'));
    expect(vault.entriesList).toHaveLength(2);
  });

  test('создание в текущей папке: запись сохраняется, экран закрывается', async () => {
    act(() => useUiStore.getState().openEditor({ folder: ids.work }));
    render(<EntryEditor folder={ids.work} />);
    fireEvent.changeText(screen.getByLabelText('Название *'), 'Новая');
    expect(screen.queryByLabelText('Теги (через запятую)')).toBeNull(); // tags removed (ADR 0008, decision 9)
    await act(async () => { fireEvent.press(screen.getByText('Сохранить')); });
    const created = vault.entriesList.find((e) => e.title === 'Новая')!;
    expect(created.folderId).toBe(ids.work);
    expect(useUiStore.getState().editor).toBeNull();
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

  test('фраза: слова, разделитель, заглавные и цифра; оценка — по числу слов; обратно к паролю', async () => {
    render(<EntryEditor />);
    const pw = () => screen.getByLabelText('Пароль').props.value as string;
    const press = (label: string) => act(async () => { fireEvent.press(screen.getByLabelText(label)); });
    await waitFor(() => expect(pw()).toHaveLength(20));
    await press('Вид: Фраза');
    await press('Разделитель: пробел');
    await waitFor(() => expect(pw()).toMatch(/^([A-Z][a-z-]*\d? ){5}[A-Z][a-z-]*\d?$/));
    expect(pw().replace(/\D/g, '')).toHaveLength(1);
    expect(screen.getByText('Надёжный')).toBeTruthy();
    expect(screen.queryByLabelText('Длиннее')).toBeNull();
    await press('Слова с заглавной буквы');
    await press('Добавить цифру');
    await waitFor(() => expect(pw()).toMatch(/^([a-z-]+ ){5}[a-z-]+$/));
    expect(screen.getByText('Средний')).toBeTruthy();   // 6 слов — 77,5 бита, хотя букв больше тридцати
    await press('Больше слов');
    await waitFor(() => expect(pw().split(' ')).toHaveLength(7));
    expect(screen.getByText('Надёжный')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Пароль'), 'short');
    expect(screen.getByText('Слабый')).toBeTruthy();   // своё значение — обычная оценка
    await press('Вид: Пароль');
    await waitFor(() => expect(pw()).toHaveLength(20));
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

  test('выбор папки открывает лист поверх редактора', () => {
    render(<VaultLayers />);
    act(() => useUiStore.getState().openEditor({ folder: ids.work }));
    fireEvent.press(screen.getByText('Работа'));
    expect(useUiStore.getState().folderPick!.selected).toBe(ids.work);
    expect(screen.getByText('Выбрать')).toBeTruthy();
  });

  test('«×» с правками спрашивает подтверждение; без правок закрывает сразу', () => {
    act(() => useUiStore.getState().openEditor({ id: ids.bank }));
    render(<><EntryEditor id={ids.bank} /><DialogHost /></>);
    fireEvent.changeText(screen.getByLabelText('Логин'), 'changed');
    fireEvent.press(screen.getByLabelText('Отмена'));
    expect(screen.getByText('Выйти без сохранения?')).toBeTruthy();
    expect(useUiStore.getState().editor).not.toBeNull();
    fireEvent.press(screen.getByLabelText('Выйти'));
    expect(useUiStore.getState().editor).toBeNull();
  });

  test('удаление — только с подтверждением', async () => {
    render(<><EntryEditor id={ids.bank} /><DialogHost /></>);
    fireEvent.press(screen.getByText('Удалить запись'));
    expect(screen.getByText('Удалить «Банк»?')).toBeTruthy();
    expect(vault.find(ids.bank)).toBeDefined();
    await act(async () => { fireEvent.press(screen.getByLabelText('Удалить навсегда')); });
    expect(vault.find(ids.bank)).toBeUndefined();
    expect(vault.trashList).toEqual([]);
  });
});

describe('выбор папки', () => {
  test('новая папка создаётся внутри выбранной и выбирается', async () => {
    const onPick = jest.fn();
    act(() => { useUiStore.getState().requestFolderPick({ selected: ids.work, onPick }); });
    render(<FolderPicker />);
    fireEvent.press(screen.getByText('＋ Новая папка в «Работа»'));
    fireEvent.changeText(screen.getByLabelText('Название папки'), 'Банки');
    await act(async () => { fireEvent.press(screen.getByText('Создать')); });
    await act(async () => { fireEvent.press(screen.getByText('Выбрать')); });
    const created = vault.folderTree[0].children.find((n) => n.folder.name === 'Банки')!;
    expect(onPick).toHaveBeenCalledWith(created.folder.id);
    expect(useUiStore.getState().folderPick).toBeNull();
  });
});

describe('настройки', () => {
  test('автор списка слов для фраз указан (CC BY 3.0)', () => {
    render(<SettingsView />);
    expect(screen.getByText(WORDLIST_ATTRIBUTION)).toBeTruthy();
  });

  test('«Заблокировать»: vault заблокирован, store очищен, переход на старт', () => {
    render(<SettingsView />);
    fireEvent.press(screen.getByText('Заблокировать'));
    expect(useVaultStore.getState().vault).toBeNull();
    expect(vault.isLocked).toBe(true);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  test('тема: чипы Системная/Светлая/Тёмная, выбор сохраняется', async () => {
    render(<SettingsView />);
    fireEvent.press(screen.getByLabelText('Тема'));   // плитка открывает лист с вариантами
    expect(screen.getByLabelText('Тема: Системная').props.accessibilityState.selected).toBe(true);
    await act(async () => { fireEvent.press(screen.getByLabelText('Тема: Тёмная')); });
    expect(useSettings.getState().themeMode).toBe('dark');
    expect(screen.getByLabelText('Тема: Тёмная').props.accessibilityState.selected).toBe(true);
    await act(async () => { fireEvent.press(screen.getByLabelText('Цвета: Графит')); });
    expect(useSettings.getState().palette).toBe('graphite');
    expect(screen.getByLabelText('Цвета: Графит').props.accessibilityState.selected).toBe(true);
    await act(async () => { useSettings.setState({ palette: 'emerald' }); });
  });
});

describe('корзина (ADR 0013)', () => {
  const DAY = 24 * 3600 * 1000;
  const openTrash = () => {
    render(<><SettingsView /><DialogHost /></>);
    fireEvent.press(screen.getByLabelText('Корзина'));
  };

  test('записи из корзины нет в списке, счётчиках и избранном; о старых версиях предупреждаем, только пока корзина пуста', async () => {
    useFavorites.setState({ ids: [ids.bank], loaded: true });
    render(<><HomeScreen /><DialogHost /></>);
    fireEvent(screen.getByLabelText('Банк'), 'longPress');
    fireEvent.press(screen.getByLabelText('Удалить'));
    expect(screen.getByText(new RegExp(TRASH_UPDATE_TEXT))).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByLabelText('В корзину')); });
    expect(screen.queryByLabelText('Банк')).toBeNull();
    expect(screen.getByText('Все · 1')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Избранное'));
    expect(screen.getByText('Ничего не найдено.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Все папки'));
    fireEvent(screen.getByLabelText('GitHub'), 'longPress');
    fireEvent.press(screen.getByLabelText('Удалить'));
    expect(screen.queryByText(new RegExp(TRASH_UPDATE_TEXT))).toBeNull();
  });

  test('лист: дни до удаления, пароля нет; «Вернуть» сохраняет запись целой', async () => {
    const sodium = await testSodium();
    vault = Vault.create(sodium, 'x', KDF, () => Date.now() - 9 * DAY);   // удалили 9 дней назад
    const gh = vault.add({ title: 'GitHub', password: 'hunter2-secret' }).id;
    vault.trash(gh);
    vault = Vault.open(sodium, vault.save(), 'x');
    act(() => { useVaultStore.setState({ vault, rev: 2 }); });
    openTrash();
    expect(screen.getByText('1 запись')).toBeTruthy();
    expect(screen.getByText('Ещё 21 день')).toBeTruthy();
    expect(screen.queryByText('hunter2-secret')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByLabelText('Вернуть: GitHub')); });
    expect(vault.find(gh)!.password).toBe('hunter2-secret');
    expect(screen.getByText('Корзина пуста.')).toBeTruthy();
  });

  test('удалить одну навсегда и очистить корзину — с подтверждением', async () => {
    vault.trash(ids.gh);
    vault.trash(ids.bank);
    openTrash();
    fireEvent.press(screen.getByLabelText('Удалить навсегда: GitHub'));
    expect(vault.trashList).toHaveLength(2);
    await act(async () => { fireEvent.press(screen.getByLabelText('Удалить')); });
    expect(vault.trashList.map((e) => e.id)).toEqual([ids.bank]);
    fireEvent.press(screen.getByLabelText('Очистить корзину'));
    await act(async () => { fireEvent.press(screen.getByLabelText('Очистить')); });
    expect(vault.allEntries.every((e) => e.deleted && e.password === '')).toBe(true);
  });
});
