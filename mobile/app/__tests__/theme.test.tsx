import fs from 'fs';
import path from 'path';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { HomeScreen } from '../src/ui/HomeScreen';
import { VaultTabs } from '../src/ui/VaultTabs';
import { EntryView } from '../src/ui/EntryView';
import { EntryEditor } from '../src/ui/EntryEditor';
import { SettingsView } from '../src/ui/SettingsView';
import { FolderPicker } from '../src/ui/FolderPicker';
import { BottomBar } from '../src/ui/BottomBar';
import { Toast, PromptModal } from '../src/ui/widgets';
import { StrengthMeter } from '../src/ui/components';
import { barBottom, barTop } from '../src/ui/motion';
import { avatarColor, dark, initialOf, light, resolveTheme, useTheme, AVATAR_COLORS } from '../src/ui/theme';
import { useSettings } from '../src/store/settingsStore';
import Unlock from '../app/(auth)/unlock';
import Welcome from '../app/(auth)/welcome';
import Create from '../app/(auth)/create';
import { MemFs, testSodium } from './helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));
jest.mock('../src/services/clipboard', () => ({ ...jest.requireActual('../src/services/clipboard'), secretClipboard: { copy: jest.fn() } }));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
let entryId = '';

beforeEach(async () => {
  jest.clearAllMocks();
  useSettings.setState({ themeMode: 'system', loaded: true });
  const sodium = await testSodium();
  (jest.requireMock('../src/services/sodium') as { getSodium: jest.Mock }).getSodium.mockResolvedValue(sodium);
  defaultDeps.files = new LocalVaultStore(new MemFs());
  const vault = Vault.create(sodium, 'correct horse battery staple', KDF);
  const work = vault.addFolder('Работа');
  entryId = vault.add({ title: 'GitHub', username: 'user1', password: 'pw-one', url: 'https://example.org', folderId: work.id }).id;
  vault.add({ title: 'Банк', username: 'user2', password: 'pw-two' });
  act(() => { useVaultStore.setState({ vault, rev: 1 }); });
});


const SCHEMES = ['light', 'dark'] as const;
const colorScheme = jest.requireMock('react-native/Libraries/Utilities/useColorScheme') as { default: jest.Mock };
const setScheme = (s: 'light' | 'dark') => colorScheme.default.mockReturnValue(s);
const bgOf = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as never)?.backgroundColor;

function Probe() { return <Text testID="bg">{useTheme().bg}</Text>; }

describe('тема', () => {
  test.each(SCHEMES)('useTheme следует системной схеме: %s', (scheme) => {
    setScheme(scheme);
    render(<Probe />);
    expect(screen.getByTestId('bg').props.children).toBe((scheme === 'dark' ? dark : light).bg);
  });

  test('настройка темы перекрывает системную (светлая/тёмная/системная)', () => {
    setScheme('dark');
    expect(resolveTheme('light', 'dark')).toBe(light);
    expect(resolveTheme('dark', 'light')).toBe(dark);
    expect(resolveTheme('system', 'dark')).toBe(dark);
    expect(resolveTheme('system', 'light')).toBe(light);
    act(() => { useSettings.setState({ themeMode: 'light' }); });
    render(<Probe />);
    expect(screen.getByTestId('bg').props.children).toBe(light.bg);
  });

  test('токены Sanduq 3.0: мятный акцент, оба набора с одинаковыми ключами', () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    expect([light.bg, dark.bg]).toEqual(['#F3F4F1', '#0B0C0A']);
    expect([light.accent, dark.accent]).toEqual(['#6BE3A4', '#6BE3A4']);
    expect([light.onAccent, dark.onAccent]).toEqual(['#0E0F0C', '#0E0F0C']);
    expect([light.nav, dark.nav]).toEqual(['#0E0F0C', '#1C1F19']);
  });

  test('цвета состояний 3.0: danger, warn', () => {
    expect([light.danger, light.warn]).toEqual(['#C93A2B', '#B26A00']);
    expect([dark.danger, dark.warn]).toEqual(['#FF7A66', '#F5B94A']);
  });

  test('аватар: цвет стабилен по названию, из палитры; инициал — первая буква заглавной', () => {
    expect(avatarColor('GitHub')).toBe(avatarColor('GitHub'));
    expect(AVATAR_COLORS).toContain(avatarColor('Банк'));
    expect(initialOf(' банк')).toBe('Б');
    expect(initialOf('')).toBe('?');
  });

  test('в экранах и компонентах нет захардкоженных цветов (только theme.ts и знак бренда)', () => {
    const root = path.resolve(__dirname, '..');
    const files = ['src/ui', 'app'].flatMap((d) => {
      const walk = (p: string): string[] => fs.readdirSync(p, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? walk(path.join(p, e.name)) : [path.join(p, e.name)]));
      return walk(path.join(root, d));
    }).filter((f) => /\.tsx?$/.test(f) && !/theme\.ts$|Brand\.tsx$/.test(f));
    const offenders = files.filter((f) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(fs.readFileSync(f, 'utf8')));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});

describe.each(SCHEMES)('рендер экранов — %s', (scheme) => {
  const t = scheme === 'dark' ? dark : light;
  beforeEach(() => { setScheme(scheme); });

  test('список 3.0: сводка, раздел «Все по алфавиту», плитки-аватары, фон темы', () => {
    render(<VaultTabs />);
    expect(screen.getByText('Записи')).toBeTruthy();   // подпись вкладки в нижней панели
    screen.unmount();
    const { toJSON } = render(<HomeScreen />);
    expect(screen.getByText('Все по алфавиту')).toBeTruthy();
    expect(screen.getByText(/^\d+ (запись|записи|записей)$/)).toBeTruthy();   // сводка «N записей», чипы не подходят
    expect(screen.getAllByText('Б', { includeHiddenElements: true }).length).toBe(1);   // плитка-аватар (скрыта от скринридера)
    expect(screen.getByLabelText('Папка Работа, записей: 1')).toBeTruthy();   // чип папки
    expect(screen.getByLabelText('Копировать пароль: Банк')).toBeTruthy();
    expect(bgOf((toJSON() as { props: { style?: unknown } }))).toBe(t.bg);
  });

  test('запись (лист, макет 02): копирование пароля в строке, пароль скрыт, «Удалить» и «Изменить»', () => {
    render(<EntryView id={entryId} />);
    expect(screen.getByLabelText('Копировать пароль')).toBeTruthy();
    expect(screen.getByTestId('password-value').props.children).toMatch(/^•+$/);
    expect(screen.getByText('Удалить')).toBeTruthy();
    expect(screen.getByText('Изменить')).toBeTruthy();
  });

  test('редактор', () => {
    render(<EntryEditor />);
    expect(screen.getByText('Новая запись')).toBeTruthy();
    expect(screen.getByLabelText('Название *')).toBeTruthy();
    expect(screen.getByText('Новый')).toBeTruthy();   // генератор на карточке пароля (макет 03)
    expect(screen.getByText('Скопировать')).toBeTruthy();
  });

  test('разблокировка: поле мастер-пароля — основное действие; биометрии нет', () => {
    const { toJSON } = render(<Unlock />);
    expect(screen.getByText('Хранилище заблокировано')).toBeTruthy();
    expect(screen.getByLabelText('Мастер-пароль').props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText('Открыть')).toBeTruthy();
    expect(screen.queryByText(/Face ID|Отпечаток/)).toBeNull();
    expect(bgOf(toJSON() as never)).toBe(t.bg);
  });

  test('Welcome, создание, настройки, генератор, папки', () => {
    render(<Welcome />);
    expect(screen.getByText('Sanduq')).toBeTruthy();
    expect(screen.getByLabelText('Начать без Google')).toBeTruthy();
    render(<Create />);
    expect(screen.getByText('Новое хранилище')).toBeTruthy();
    render(<SettingsView />);
    expect(screen.getByText('Заблокировать')).toBeTruthy();
    render(<FolderPicker />);
    expect(screen.getByText('Выбрать')).toBeTruthy();
  });

  test('tab bar, toast, диалог', () => {
    render(<BottomBar items={[{ key: 'a', label: 'Хранилище', focused: true, onPress: jest.fn() }, { key: 'b', label: 'Генератор', focused: false, onPress: jest.fn() }]} />);
    expect(screen.getByLabelText('Новая запись')).toBeTruthy();
    expect(screen.getByLabelText('Хранилище').props.accessibilityState).toEqual({ selected: true });
    render(<Toast text="Логин скопирован" />);
    expect(screen.getByText('Логин скопирован')).toBeTruthy();
    render(<PromptModal visible title="Новая папка" confirmLabel="Создать" onSubmit={jest.fn()} onCancel={jest.fn()} />);
    expect(screen.getByText('Новая папка')).toBeTruthy();
  });
});

describe('отступы', () => {
  test('тост стоит выше нижней панели при любой безопасной зоне', () => {
    for (const inset of [0, 20, 34]) expect(barTop(inset)).toBe(barBottom(inset) + 68);
    render(<Toast text="Скопировано" />);
    expect(StyleSheet.flatten(screen.UNSAFE_getByProps({ accessibilityRole: 'alert' }).props.style).bottom).toBeGreaterThan(barTop(0));
  });
  test('у пустого поля нового пароля видно требование к длине, потом — оценка', () => {
    const { rerender } = render(<StrengthMeter password="" hint="от 12 символов" />);
    expect(screen.getByText('от 12 символов')).toBeTruthy();
    rerender(<StrengthMeter password="abc" hint="от 12 символов" />);
    expect(screen.queryByText('от 12 символов')).toBeNull();
    expect(screen.getByText('Слабый')).toBeTruthy();
  });
});
