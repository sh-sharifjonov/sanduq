// «Прошлые версии»: список, пароль, просмотр, возврат записей, исправление повреждённого файла. Хранилища настоящие, Drive — заглушка.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import type { RemoteVersion, VersionOpen } from '../../../packages/sync/src/syncTypes';
import OpenRemote from '../app/(auth)/open-remote';
import Unlock from '../app/(auth)/unlock';
import VersionsRoute from '../app/(auth)/versions';
import { syncController, useSyncStatus } from '../src/sync/runtime';
import { useUiStore } from '../src/store/uiStore';
import { defaultDeps, useVaultStore } from '../src/store/vaultStore';
import { DialogHost } from '../src/ui/Dialogs';
import { SettingsView } from '../src/ui/SettingsView';
import { onSyncStatusPress } from '../src/ui/SyncStatus';
import { VersionsPage } from '../src/ui/Versions';
import {
  PICK_VERSION, REPAIR_CONFIRM, REPAIR_LABEL, VERSIONS_EMPTY, VERSIONS_NO_FILE, VERSIONS_TITLE, restoreConfirmText, versionDate, versionOpenError, versionSummary,
} from '../src/ui/versionsText';
import { testSodium } from './helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const mockRouter = router as unknown as Record<'push' | 'replace', jest.Mock>;
const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'correct horse battery staple';
const version = (id: string, day: number, current = false): RemoteVersion => ({ id, fileId: 'f1', current, modifiedTime: new Date(2026, 11, day, 12, 30).getTime() });
const NOW = version('r3', 30, true), OLD = version('r2', 20);
const opened = (vault: Vault): VersionOpen => ({ status: 'opened', vault, otherVault: false });
const press = (label: string) => act(async () => { fireEvent.press(screen.getByLabelText(label)); });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 70)); });

/** Хранилище, где после версии удалили «Почта» и сменили пароль в «Банк». */
async function vaults() {
  const vault = Vault.create(await testSodium(), PW, KDF);
  const mail = vault.add({ title: 'Почта', username: 'ann', password: 'S3cret!' });
  const bank = vault.add({ title: 'Банк', password: 'old' });
  vault.add({ title: 'Та же' });
  const old = vault.openVersion(vault.save())!;
  vault.delete(mail.id);
  vault.update({ ...bank, password: 'new' });
  return { vault, old, mail, bank };
}

const saveLocal = jest.fn(async (_v: Vault) => undefined);
let list: jest.SpyInstance;
let openVersion: jest.SpyInstance;
beforeEach(() => {
  jest.restoreAllMocks();
  mockRouter.push.mockClear(); mockRouter.replace.mockClear(); saveLocal.mockClear();
  defaultDeps.saveLocal = saveLocal;
  list = jest.spyOn(syncController, 'listVersions').mockResolvedValue({ status: 'ok', versions: [NOW, OLD] });
  openVersion = jest.spyOn(syncController, 'openVersion').mockResolvedValue({ status: 'gone' });
  jest.spyOn(syncController, 'oldRevisions').mockResolvedValue(null);
  act(() => { useSyncStatus.setState({ indicator: 'synced' }); useUiStore.getState().reset(); });
});
afterEach(() => { act(() => { useVaultStore.setState({ vault: null, busy: false }); }); });

async function showPage(vault: Vault) {
  act(() => { useVaultStore.setState({ vault }); });
  const r = render(<><VersionsPage /><DialogHost /></>);
  await act(async () => undefined);
  return r;
}

describe('список', () => {
  test('даты; текущую версию открыть нельзя; удалённая в Drive — причина на экране', async () => {
    await showPage((await vaults()).vault);
    expect(screen.getByText('Текущая')).toBeTruthy();
    expect(screen.queryByLabelText(versionDate(NOW.modifiedTime))).toBeNull();
    await press(versionDate(OLD.modifiedTime));
    expect(openVersion).toHaveBeenCalledWith(OLD, undefined);
    expect(screen.getByText(versionOpenError.gone)).toBeTruthy();
  });

  test('нет сети → «Попробовать снова»; версий нет; файла нет', async () => {
    list.mockResolvedValueOnce({ status: 'offline' });
    await showPage((await vaults()).vault);
    expect(screen.getByText(versionOpenError.offline)).toBeTruthy();
    list.mockResolvedValueOnce({ status: 'ok', versions: [NOW] });
    await press('Попробовать снова');
    expect(screen.getByText(VERSIONS_EMPTY)).toBeTruthy();
    screen.unmount();
    list.mockResolvedValueOnce({ status: 'ok', versions: null });
    await showPage((await vaults()).vault);
    expect(screen.getByText(VERSIONS_NO_FILE)).toBeTruthy();
  });

  test('ключи не подошли → пароль той версии; неверный — ошибка, верный — просмотр', async () => {
    const { vault, old } = await vaults();
    await showPage(vault);
    openVersion.mockResolvedValueOnce({ status: 'needsPassword' });
    await press(versionDate(OLD.modifiedTime));
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль той версии'), 'bad');
    openVersion.mockResolvedValueOnce({ status: 'wrongPassword' });
    await press('Открыть версию'); await settle();
    expect(screen.getByText('Неверный мастер-пароль.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль той версии'), PW);
    openVersion.mockResolvedValueOnce(opened(old));
    await press('Открыть версию'); await settle();
    expect(openVersion).toHaveBeenLastCalledWith(OLD, PW);
    expect(screen.getByText(versionSummary(1, 1))).toBeTruthy();
  });
});

describe('открытая версия', () => {
  test('просмотр ничего не меняет, пароль скрыт; выход блокирует версию, но не хранилище', async () => {
    const { vault, old } = await vaults();
    await showPage(vault);
    openVersion.mockResolvedValueOnce(opened(old));
    await press(versionDate(OLD.modifiedTime));
    await press('Почта');
    expect(screen.getByText('ann')).toBeTruthy();
    expect(screen.queryByText('S3cret!')).toBeNull();
    await press('Показать пароль');
    expect(screen.getByText('S3cret!')).toBeTruthy();
    await press('К списку версий');
    expect(old.isLocked).toBe(true);
    expect(vault.isLocked).toBe(false);
    expect(saveLocal).not.toHaveBeenCalled();
  });

  test('страница закрыта, пока версия открывалась, — версия сразу блокируется', async () => {
    const { vault, old } = await vaults();
    let answer!: (r: VersionOpen) => void;
    const page = await showPage(vault);
    openVersion.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await press(versionDate(OLD.modifiedTime));
    page.unmount();
    await act(async () => { answer(opened(old)); });
    expect(old.isLocked).toBe(true);
  });

  test('удалённая запись возвращается сразу, замена нынешних значений — после подтверждения; обе сохраняются', async () => {
    const { vault, old, mail, bank } = await vaults();
    await showPage(vault);
    openVersion.mockResolvedValueOnce(opened(old));
    await press(versionDate(OLD.modifiedTime));
    await press('Вернуть «Почта»');
    await press('Вернуть выбранные (1)');
    expect(vault.find(mail.id)!.password).toBe('S3cret!');
    expect(vault.find(bank.id)!.password).toBe('new');
    expect(saveLocal).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Возвращено записей: 1.')).toBeTruthy();

    await press('Вернуть все удалённые и изменённые (1)');
    expect(screen.getByText(restoreConfirmText(1))).toBeTruthy();
    expect(vault.find(bank.id)!.password).toBe('new');
    await press('Вернуть');
    expect(vault.find(bank.id)!.password).toBe('old');
    expect(saveLocal).toHaveBeenCalledTimes(2);
    expect(screen.getByText(versionSummary(0, 0))).toBeTruthy();
  });
});

describe('повреждённый файл в Drive', () => {
  test('статус → страница версий; исправление только после подтверждения', async () => {
    const repair = jest.spyOn(syncController, 'repairRemote').mockResolvedValue({ status: 'merged' });
    act(() => { useSyncStatus.setState({ indicator: 'remoteCorrupted' }); });
    await showPage((await vaults()).vault);
    act(() => { onSyncStatusPress('remoteCorrupted'); });
    await press(PICK_VERSION);
    expect(useUiStore.getState().versions).toBe(true);
    await press(REPAIR_LABEL);
    expect(screen.getByText(REPAIR_CONFIRM)).toBeTruthy();
    expect(repair).not.toHaveBeenCalled();
    await press('Заменить файл');
    expect(repair).toHaveBeenCalledTimes(1);
    act(() => { useSyncStatus.setState({ indicator: 'synced' }); });
    expect(screen.getByText('Файл в Google Drive исправлен.')).toBeTruthy();
  });

  test('файл цел — исправлять нечего', async () => {
    await showPage((await vaults()).vault);
    expect(screen.queryByLabelText(REPAIR_LABEL)).toBeNull();
  });

  test('вход: «Выбрать прошлую версию» — только если файл повреждён и копии на устройстве нет', async () => {
    const corrupted = jest.fn(async () => ({ ok: false, error: 'corrupted' }) as const);
    const onlyInDrive = jest.fn(async () => true);
    act(() => { useVaultStore.setState({ openFromDrive: corrupted, unlock: corrupted, onlyInDrive }); });
    const first = render(<OpenRemote />);
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль'), PW);
    await press('Открыть это хранилище');
    await press(PICK_VERSION);
    expect(mockRouter.push).toHaveBeenCalledWith('/versions');
    first.unmount();

    onlyInDrive.mockResolvedValue(false);
    render(<Unlock />);
    await act(async () => { fireEvent.changeText(screen.getByLabelText('Мастер-пароль'), PW); });
    await press('Открыть');
    expect(corrupted).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText(PICK_VERSION)).toBeNull();
  });

  test('экран версий до входа: пароль версии → хранилище открыто; ошибка записи — текст, версия заблокирована', async () => {
    const { old } = await vaults();
    const adopt = jest.fn(async (_v: RemoteVersion, _vault: Vault) => ({ ok: false, error: 'saveFailed' }) as { ok: true } | { ok: false; error: 'saveFailed' });
    act(() => { useVaultStore.setState({ adoptVersion: adopt }); });
    render(<VersionsRoute />);
    await act(async () => undefined);
    openVersion.mockResolvedValueOnce({ status: 'needsPassword' });
    await press(versionDate(OLD.modifiedTime));
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль той версии'), PW);
    openVersion.mockResolvedValueOnce(opened(old));
    await press('Открыть версию'); await settle();
    expect(adopt).toHaveBeenCalledWith(OLD, old);
    expect(old.isLocked).toBe(true);
    expect(mockRouter.replace).not.toHaveBeenCalled();

    adopt.mockResolvedValueOnce({ ok: true });
    fireEvent.changeText(screen.getByLabelText('Мастер-пароль той версии'), PW);
    openVersion.mockResolvedValueOnce(opened((await vaults()).old));
    await press('Открыть версию'); await settle();
    expect(mockRouter.replace).toHaveBeenCalledWith('/vault');
  });
});

test('настройки: строка «Прошлые версии» — только при входе в Google', async () => {
  const first = render(<SettingsView />);
  await press(VERSIONS_TITLE);
  expect(useUiStore.getState().versions).toBe(true);
  first.unmount();
  act(() => { useSyncStatus.setState({ indicator: 'signedOut' }); });
  render(<SettingsView />);
  await act(async () => undefined);
  expect(screen.queryByLabelText(VERSIONS_TITLE)).toBeNull();
});
