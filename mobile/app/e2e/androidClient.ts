// Android-клиент: настоящая сборка приложения (src/sync/runtime.ts + installSync), то есть vaultStore, SyncController,
// SyncEngine, LocalVaultStore, GoogleAccount и GoogleDriveRemote, как их соединяет корневой layout. Без экранов.
import type { useVaultStore } from '../src/store/vaultStore';
import type { useFavorites } from '../src/store/favoritesStore';
import type { syncController } from '../src/sync/runtime';
import type { VaultEntry } from '../../../packages/core/src/sanduq';
import type { FakeDrive } from './fakeDrive';

export interface AndroidClient {
  store: typeof useVaultStore;
  sync: typeof syncController;
  favorites: typeof useFavorites;
  /** Файлы приложения (в памяти). */
  files: Map<string, string>;
  token: string;
  /** Потянуть список вниз: синк и его итог. Свои правки мог уже отправить синк по таймеру или после разблокировки — тогда `upToDate`. */
  refresh(): Promise<string | undefined>;
  /** refresh с успешным итогом. */
  synced(): Promise<void>;
  /** Единственное место, где сценарии удаляют запись на Android. */
  deleteEntry(title: string): Promise<void>;
  entry(title: string): VaultEntry | undefined;
  titles(): string[];
  /** Имена папок от корня до папки записи. */
  folderOf(title: string): string[];
}

/** Новое устройство: чистые модули приложения и пустые файлы. */
export function startAndroid(drive: FakeDrive): AndroidClient {
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  const runtime = require('../src/sync/runtime') as typeof import('../src/sync/runtime');
  const { useVaultStore: store } = require('../src/store/vaultStore') as typeof import('../src/store/vaultStore');
  const { useFavorites: favorites } = require('../src/store/favoritesStore') as typeof import('../src/store/favoritesStore');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const driveFetch = async (input: string, init: RequestInit = {}) => {
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const r = await drive.handle({ method: init.method ?? 'GET', url: input, headers, body: (init.body as string | undefined) ?? '' });
    return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: { 'Content-Type': r.type } });
  };
  // После загрузки модулей: Expo ставит свой fetch ленивым геттером.
  Object.defineProperty(globalThis, 'fetch', { value: driveFetch, configurable: true, writable: true });

  const { files } = jest.requireMock('expo-file-system/legacy') as { files: Map<string, string> };
  const { session } = jest.requireMock('@react-native-google-signin/google-signin') as { session: { token: string } };
  session.token = drive.issueToken('e2e-android-client');
  runtime.installSync();

  const live = () => store.getState().vault?.entriesList ?? [];
  const client: AndroidClient = {
    store, favorites, files, sync: runtime.syncController, token: session.token,
    refresh: async () => (await runtime.syncController.refresh())?.status,
    synced: async () => {
      const status = await client.refresh();
      if (status !== 'uploaded' && status !== 'merged' && status !== 'upToDate') throw new Error(`Android sync: ${status}`);
    },
    deleteEntry: async (title) => {
      if (!(await store.getState().deleteEntry(client.entry(title)!.id)).ok) throw new Error('Android deleteEntry failed.');
    },
    entry: (title) => live().find((e) => e.title === title),
    titles: () => live().map((e) => e.title).sort(),
    folderOf: (title) => store.getState().vault!.pathOf(client.entry(title)!.folderId).map((f) => f.name),
  };
  return client;
}
