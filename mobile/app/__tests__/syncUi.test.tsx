import React from 'react';
import { FlatList, RefreshControl } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SyncDialogs, SyncStatusBadge, onSyncStatusPress } from '../src/ui/SyncStatus';
import { DialogHost } from '../src/ui/Dialogs';
import { MISSING_TRASH_HINT, OVERWRITE_CONFIRM, OVERWRITE_LABEL, agoText, syncStatusText } from '../src/ui/syncText';
import { syncController, useSyncStatus } from '../src/sync/runtime';
import { HomeScreen } from '../src/ui/HomeScreen';
import { SettingsView, oldRevisionsText } from '../src/ui/SettingsView';
import { useVaultStore } from '../src/store/vaultStore';
import { Vault } from '../../../packages/core/src/sanduq';
import { router } from 'expo-router';
import Welcome from '../app/(auth)/welcome';
import OpenRemote from '../app/(auth)/open-remote';
import { NO_REMOTE_HINT, SIGN_IN_FAILED_TEXT } from '../src/ui/syncText';
import { testSodium } from './helpers';

const mockRouter = router as unknown as Record<'push' | 'replace', jest.Mock>;

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const setUi = (patch: Partial<ReturnType<typeof useSyncStatus.getState>>) => act(() => { useSyncStatus.setState(patch); });

beforeEach(() => {
  jest.restoreAllMocks();
  act(() => { useSyncStatus.setState({
    indicator: 'idle', lastSyncedAt: null, passwordPrompt: false, passwordWrong: false, passwordBusy: false,
    missingPrompt: false, retryInMs: null,
  }); });
});

describe('тексты статуса', () => {
  test('время: только что / минуты / часы / дни', () => {
    const now = 10 * 24 * 3_600_000;
    expect(agoText(null, now)).toBe('ещё не проверялось');
    expect(agoText(now - 20_000, now)).toBe('только что');
    expect(agoText(now - 5 * 60_000, now)).toBe('5 мин назад');
    expect(agoText(now - 3 * 3_600_000, now)).toBe('3 ч назад');
    expect(agoText(now - 2 * 24 * 3_600_000, now)).toBe('2 дн назад');
  });
  test('статусы', () => {
    expect(syncStatusText('synced', 0, 5 * 60_000)).toBe('Синхронизировано 5 мин назад');
    expect(syncStatusText('offline', null, 0)).toContain('Офлайн');
    expect(syncStatusText('needsPassword', null, 0)).toBe('Нужен пароль');
    expect(syncStatusText('signedOut', null, 0)).toBe('Не выполнен вход в Google');
    expect(syncStatusText('remoteChanged', null, 0)).toBe('Файл в Drive изменился — синхронизирую заново');
  });
});

describe('индикатор в шапке', () => {
  test('показывает статус синка', () => {
    setUi({ indicator: 'offline' });
    render(<SyncStatusBadge />);
    expect(screen.getByText(/Офлайн/)).toBeTruthy();
  });

  test('тап по «Нужен пароль» открывает диалог пароля', () => {
    const open = jest.spyOn(syncController, 'openPasswordPrompt').mockImplementation(() => undefined);
    onSyncStatusPress('needsPassword');
    expect(open).toHaveBeenCalled();
  });

  test('тап по «не настроен» объясняет, куда смотреть (GOOGLE_SETUP.md)', () => {
    const notify = jest.fn();
    onSyncStatusPress('notConfigured', notify);
    expect(notify.mock.calls[0][0]).toContain('GOOGLE_SETUP.md');
  });

  test('тап по «не выполнен вход» предлагает войти', () => {
    render(<DialogHost />);
    act(() => { onSyncStatusPress('signedOut'); });
    expect(screen.getByText('Google Drive')).toBeTruthy();
    expect(screen.getByLabelText('Войти в Google')).toBeTruthy();
  });

  test('тап по «синхронизировано» запускает синк', () => {
    const refresh = jest.spyOn(syncController, 'refresh').mockResolvedValue(null);
    onSyncStatusPress('synced');
    expect(refresh).toHaveBeenCalled();
  });
});

describe('диалоги', () => {
  test('«нужен пароль»: ввод пароля уходит в контроллер; неверный — сообщение', async () => {
    jest.useFakeTimers();
    const submit = jest.spyOn(syncController, 'submitPassword').mockResolvedValue({ status: 'merged' });
    setUi({ passwordPrompt: true });
    render(<SyncDialogs />);
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль'), 'новый пароль');
    fireEvent.press(screen.getByText('Объединить'));
    await act(async () => { jest.advanceTimersByTime(60); });
    expect(submit).toHaveBeenCalledWith('новый пароль');
    setUi({ passwordWrong: true });
    expect(screen.getByText('Неверный мастер-пароль.')).toBeTruthy();
    jest.useRealTimers();
  });

  test('поле пароля скрыто (secureTextEntry)', () => {
    setUi({ passwordPrompt: true });
    render(<SyncDialogs />);
    expect(screen.getByLabelText('Мастер-пароль').props.secureTextEntry).toBe(true);
  });

  test('«файл пропал из Drive»: подтверждение → recreateRemote', () => {
    const recreate = jest.spyOn(syncController, 'recreateRemote').mockResolvedValue(null);
    render(<><SyncDialogs /><DialogHost /></>);
    setUi({ missingPrompt: true });
    fireEvent.press(screen.getByLabelText('Загрузить заново'));
    expect(recreate).toHaveBeenCalled();
  });
});

describe('differentVault и подсказка про корзину', () => {
  test('тап по «Другое хранилище» → предложение заменить → danger-подтверждение → overwriteRemote', () => {
    const overwrite = jest.spyOn(syncController, 'overwriteRemote').mockResolvedValue(null);
    render(<DialogHost />);
    act(() => { onSyncStatusPress('differentVault'); });
    fireEvent.press(screen.getByLabelText(OVERWRITE_LABEL));
    expect(overwrite).not.toHaveBeenCalled();           // сначала подтверждение
    expect(screen.getByText(OVERWRITE_CONFIRM)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Заменить'));
    expect(overwrite).toHaveBeenCalledTimes(1);
  });

  test('«файл пропал» показывает подсказку про корзину Drive', () => {
    render(<><SyncDialogs /><DialogHost /></>);
    setUi({ missingPrompt: true });
    expect(screen.getByText(new RegExp(MISSING_TRASH_HINT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
  });
});

describe('экраны', () => {
  async function unlocked() {
    const vault = Vault.create(await testSodium(), 'correct horse battery staple', { ops: 1, mem: 8 * 1024 * 1024 });
    act(() => { useVaultStore.setState({ vault, rev: 1 }); });
  }

  test('корень хранилища: статус в шапке и pull-to-refresh запускают синк', async () => {
    await unlocked();
    const refresh = jest.spyOn(syncController, 'refresh').mockResolvedValue(null);
    setUi({ indicator: 'synced', lastSyncedAt: Date.now() });
    render(<HomeScreen />);
    expect(screen.getByText(/Синхронизировано/)).toBeTruthy();
    await act(async () => { screen.UNSAFE_getByType(RefreshControl).props.onRefresh(); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('обновление — внутри списка: поиск закреплён над ним, карточка-сводка под индикатором', async () => {
    await unlocked();
    render(<HomeScreen />);
    const list = within(screen.UNSAFE_getByType(FlatList));
    expect(screen.getByLabelText('Поиск')).toBeTruthy();
    expect(list.queryByLabelText('Поиск')).toBeNull();
    expect(list.getByText('Моё хранилище')).toBeTruthy();
  });

  test('настройки: вход в Google, когда не выполнен; выход, когда выполнен', () => {
    setUi({ indicator: 'signedOut' });
    const { unmount } = render(<SettingsView />);
    expect(screen.getByText('Войти в Google')).toBeTruthy();
    unmount();
    setUi({ indicator: 'synced' });
    render(<SettingsView />);
    expect(screen.getByText('Выйти из Google')).toBeTruthy();
    expect(screen.getByText('Синхронизировать')).toBeTruthy();
    expect(screen.getByLabelText('Подключён')).toBeTruthy();   // значок вместо слова: адресу нужна ширина
  });

  test('настройки: старые версии в Drive после ротации — счёт, срок и «Удалить сейчас»', async () => {
    const until = new Date(2027, 0, 13).getTime();
    jest.spyOn(syncController, 'oldRevisions').mockResolvedValue({ count: 3, until });
    const del = jest.spyOn(syncController, 'deleteOldRevisions').mockResolvedValue(undefined);
    setUi({ indicator: 'synced', lastSyncedAt: Date.now() });
    render(<SettingsView />);
    expect(await screen.findByText(/В Drive 3 версии до смены пароля, Google удалит их сам до 13\.01\.2027/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText('Удалить сейчас')); });
    expect(del).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Удалить сейчас')).toBeNull();
  });

  test('склонение «версия/версии/версий»', () => {
    const t = (count: number) => oldRevisionsText({ count, until: 0 }).split(' ').slice(2, 4).join(' ');
    expect([1, 2, 5, 11, 21, 22, 25].map(t)).toEqual(['1 версия', '2 версии', '5 версий', '11 версий', '21 версия', '22 версии', '25 версий']);
  });
});

describe('Welcome: «Войти через Google» открывает хранилище из Drive', () => {
  const OPEN = 'Войти через Google';
  beforeEach(() => mockRouter.push.mockClear());

  test('в Drive есть файл → экран пароля', async () => {
    jest.spyOn(syncController, 'signInAndProbe').mockResolvedValue({ ok: true, hasRemote: true });
    render(<Welcome />);
    await act(async () => { fireEvent.press(screen.getByText(OPEN)); });
    expect(mockRouter.push).toHaveBeenCalledWith('/open-remote');
  });

  test('в Drive пусто → подсказка создать хранилище', async () => {
    jest.spyOn(syncController, 'signInAndProbe').mockResolvedValue({ ok: true, hasRemote: false });
    render(<Welcome />);
    await act(async () => { fireEvent.press(screen.getByText(OPEN)); });
    expect(screen.getByText(NO_REMOTE_HINT)).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  test('не настроено / отмена — понятное сообщение', async () => {
    const probe = jest.spyOn(syncController, 'signInAndProbe').mockResolvedValue({ ok: false, reason: 'notConfigured' });
    render(<Welcome />);
    await act(async () => { fireEvent.press(screen.getByText(OPEN)); });
    expect(screen.getByText(SIGN_IN_FAILED_TEXT.notConfigured)).toBeTruthy();
    expect(SIGN_IN_FAILED_TEXT.notConfigured).toContain('GOOGLE_SETUP.md');
    probe.mockResolvedValue({ ok: false, reason: 'cancelled' });
    await act(async () => { fireEvent.press(screen.getByText(OPEN)); });
    expect(screen.getByText(SIGN_IN_FAILED_TEXT.cancelled)).toBeTruthy();
  });

  test('экран пароля: успех → список; ошибка — текст', async () => {
    const openFromDrive = jest.fn(async () => ({ ok: false, error: 'wrongPassword' }) as const);
    act(() => { useVaultStore.setState({ openFromDrive }); });
    render(<OpenRemote />);
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль'), 'pw');
    await act(async () => { fireEvent.press(screen.getByText('Открыть это хранилище')); });
    expect(screen.getByText('Неверный мастер-пароль.')).toBeTruthy();
    openFromDrive.mockResolvedValue({ ok: true } as never);
    await act(async () => { fireEvent.press(screen.getByText('Открыть это хранилище')); });
    expect(mockRouter.replace).toHaveBeenCalledWith('/vault');
  });
});
