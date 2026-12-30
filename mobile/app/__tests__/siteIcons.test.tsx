// Иконки сайтов (ADR 0010): загрузка через хранилище, показ в списке, переключатель.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import vectors from '../../../test-vectors/icons.json';
import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { createVaultStore } from '../src/store/vaultStore';
import { createSettingsStore, parseSettings, SETTINGS_FILE_NAME, useSettings } from '../src/store/settingsStore';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { Avatar } from '../src/ui/components';
import { SettingsView } from '../src/ui/SettingsView';
import { MemFs, testSodium } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() } }));
jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const GOOD = 'correct horse battery staple';
const ICON = vectors.icons[0]!.icon;
const PNG = new Uint8Array(Buffer.from(ICON, 'base64'));

async function setup() {
  const sodium = await testSodium();
  const saveLocal = jest.fn(async (_v: Vault) => undefined);
  const store = createVaultStore({ sodium: async () => sodium, files: new LocalVaultStore(new MemFs()), kdf: KDF, yieldToUi: async () => undefined, saveLocal });
  await store.getState().createVault(GOOD, GOOD, true);
  await store.getState().addEntry({ title: 'GitHub', url: 'https://github.com/login' });
  saveLocal.mockClear();
  return { store, saveLocal };
}

test('иконка загружена: одно сохранение, экраны перерисованы, повтор ничего не делает', async () => {
  const { store, saveLocal } = await setup();
  const rev = store.getState().rev;
  const load = jest.fn(async (_host: string) => PNG);
  await store.getState().loadIcons(load, () => true);
  await store.getState().loadIcons(load, () => true);
  expect(load.mock.calls).toEqual([['github.com']]);
  expect(store.getState().vault!.entriesList[0]!.icon).toBe(ICON);
  expect(saveLocal).toHaveBeenCalledTimes(1);
  expect(store.getState().rev).toBe(rev + 1);
});

test('выключено или заблокировано — ни запросов, ни записи', async () => {
  const { store, saveLocal } = await setup();
  const load = jest.fn(async (_host: string) => PNG);
  await store.getState().loadIcons(load, () => false);
  expect(load).not.toHaveBeenCalled();
  await store.getState().loadIcons(async () => { store.getState().lock(); return PNG; }, () => true);
  await store.getState().loadIcons(load, () => true);
  expect(load).not.toHaveBeenCalled();
  expect(saveLocal).not.toHaveBeenCalled();
});

test('плитка: иконка вместо буквы, без иконки — буква', () => {
  render(<Avatar title="GitHub" icon={ICON} />);
  expect(screen.getByTestId('site-icon', { includeHiddenElements: true }).props.source).toEqual({ uri: `data:image/png;base64,${ICON}` });
  expect(screen.queryByText('G', { includeHiddenElements: true })).toBeNull();
  screen.rerender(<Avatar title="GitHub" icon="" />);
  expect(screen.getByText('G', { includeHiddenElements: true })).toBeTruthy();
});

test('настройка: по умолчанию включена, выключение сохраняется; в «Ещё» сказано, что уходит в Google', async () => {
  const fs = new MemFs();
  const settings = createSettingsStore(fs);
  expect(settings.getState().siteIcons).toBe(true);
  await settings.getState().setSiteIcons(false);
  expect(parseSettings(fs.files.get(fs.documentDirectory + SETTINGS_FILE_NAME)!).siteIcons).toBe(false);

  render(<SettingsView />);
  expect(screen.getByText(/отправляются в Google/)).toBeTruthy();
  act(() => { fireEvent(screen.getByLabelText('Иконки сайтов'), 'press'); });
  await waitFor(() => expect(useSettings.getState().siteIcons).toBe(false));
});
