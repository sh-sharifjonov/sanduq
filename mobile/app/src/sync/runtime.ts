// Сборка синка для приложения: один движок, один вход в Google, один контроллер на процесс.
// Подключение к vaultStore — `installSync()` (вызывается один раз из корневого layout).
import { AppState } from 'react-native';
import { getSodium } from '../services/sodium';
import { secretClipboard } from '../services/clipboard';
import { defaultDeps } from '../store/vaultStore';
import { GoogleAccount, configFromEnv, nativeGoogleSdk } from './GoogleAuth';
import { GoogleDriveRemote } from './GoogleDriveRemote';
import { LocalVaultStore } from './LocalVaultStore';
import { SyncController } from './SyncController';
import { SyncEngine } from './SyncEngine';

const local = new LocalVaultStore();
export const googleAccount = new GoogleAccount(nativeGoogleSdk, configFromEnv());
const remote = new GoogleDriveRemote(googleAccount);
export const syncEngine = new SyncEngine({ remote, local, sodium: getSodium });
export const syncController = new SyncController({ engine: syncEngine, remote, account: googleAccount, appState: AppState });
export const useSyncStatus = syncController.useStatus;

/** Подключить синк к хранилищу: сохранения идут через движок (dirty), разблокировка запускает синк, блокировка — гасит. */
export function installSync(): void {
  defaultDeps.files = local;
  defaultDeps.saveLocal = (vault) => syncController.saveLocal(vault);
  defaultDeps.openRemote = (password) => syncEngine.openRemote(password);
  defaultDeps.onUnlocked = (vault, notifyChanged) => syncController.start(vault, notifyChanged);
  defaultDeps.onLock = () => {
    syncController.stop();
    // Буфер: если там ещё наш текст — очищаем сразу, не дожидаясь 30 с.
    void secretClipboard.clearIfOurs();
  };
}
