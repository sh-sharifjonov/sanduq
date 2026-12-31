// Сборка синка для приложения: один движок, один вход в Google, один контроллер на процесс.
// Подключение к vaultStore — `installSync()` (вызывается один раз из корневого layout).
import { AppState } from 'react-native';
import { getSodium } from '../services/sodium';
import { secretClipboard } from '../services/clipboard';
import { biometric } from '../services/biometricRuntime';
import { refreshBiometricKey } from '../services/biometricFlow';
import { useKit } from '../store/kitStore';
import { createAutolock } from '../services/autolock';
import { useSettings } from '../store/settingsStore';
import { defaultDeps, useVaultStore } from '../store/vaultStore';
import { GoogleAccount, configFromEnv, nativeGoogleSdk } from './GoogleAuth';
import { GoogleDriveRemote } from '../../../../packages/sync/src/GoogleDriveRemote';
import { LocalVaultStore } from './LocalVaultStore';
import { vaultLocation } from './vaultLocation';
import { SyncController } from './SyncController';
import { SyncEngine } from '../../../../packages/sync/src/SyncEngine';
import { fetchSiteIcon } from '../../../../packages/sync/src/siteIcons';

// Файл хранилища не читаем, пока не известно выбранное место (иначе на старте «хранилища нет»).
vaultLocation.ready = useSettings.getState().load();
const local = new LocalVaultStore();
export const googleAccount = new GoogleAccount(nativeGoogleSdk, configFromEnv());
const remote = new GoogleDriveRemote(googleAccount);
export const syncEngine = new SyncEngine({ remote, local, sodium: getSodium });
export const syncController = new SyncController({ engine: syncEngine, remote, account: googleAccount, appState: AppState,
  keepCopy: () => useSettings.getState().keepLocalCopy,
  onKeyChanged: (vault) => { void refreshBiometricKey(biometric, vault, getSodium); },
});
export const useSyncStatus = syncController.useStatus;

/** Автоблокировка по AppState (SECURITY.md §4): таймаут берётся из Настроек в момент ухода в фон. */
export const autolock = createAutolock({
  appState: AppState,
  now: Date.now,
  getTimeoutSeconds: () => useSettings.getState().autolockSeconds,
  isUnlocked: () => useVaultStore.getState().vault !== null,
  lock: () => useVaultStore.getState().lock(),
});

/** Иконки сайтов (ADR 0010): после разблокировки, правки, слияния и включения настройки. */
export function installSiteIcons(): void {
  const load = () => { void useVaultStore.getState().loadIcons((host) => fetchSiteIcon(host), () => useSettings.getState().siteIcons); };
  useVaultStore.subscribe((s, was) => { if (s.vault !== was.vault || s.rev !== was.rev) load(); });
  useSettings.subscribe((s, was) => { if (s.siteIcons !== was.siteIcons) load(); });
}

/** Android отдаёт буфер только приложению с фокусом, а он приходит чуть позже события active. */
const CLIPBOARD_FOCUS_DELAY_MS = 500;

/** Подключить синк к хранилищу: сохранения идут через движок (dirty), разблокировка запускает синк, блокировка — гасит. */
export function installSync(): void {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') setTimeout(() => { void secretClipboard.retryClear(); }, CLIPBOARD_FOCUS_DELAY_MS);
  });
  defaultDeps.files = local;
  defaultDeps.saveLocal = (vault) => syncController.saveLocal(vault);
  defaultDeps.saveRotated = (vault, purge) => syncController.saveRotated(vault, purge);
  defaultDeps.driveLinked = async () => (await local.readState()).remoteFileId !== null;
  defaultDeps.openRemote = (password) => syncEngine.openRemote(password, undefined, undefined, useSettings.getState().keepLocalCopy);
  defaultDeps.adoptVersion = (vault, version) => syncEngine.adoptVersion(vault, version);
  defaultDeps.driveOnly = () => !useSettings.getState().keepLocalCopy;
  defaultDeps.fetchRemoteJson = async () => {
    if (!googleAccount.isSignedIn()) await googleAccount.restore();   // разблокировка идёт раньше start()
    return syncEngine.downloadRemote();
  };
  defaultDeps.onUnlocked = (vault, notifyChanged) => syncController.start(vault, notifyChanged);
  defaultDeps.onMasterPasswordEntered = () => { void biometric.notePasswordEntered(); };
  defaultDeps.onRotated = (vault) => { void refreshBiometricKey(biometric, vault, getSodium); };
  defaultDeps.onLock = () => {
    syncController.stop();
    useKit.getState().clear();   // новый код восстановления не должен пережить блокировку
    // Буфер: если там ещё наш текст — очищаем сразу, не дожидаясь 30 с.
    void secretClipboard.clearIfOurs();
  };
}

let installed = false;
/**
 * Всё, что живёт столько же, сколько процесс, — один раз, кто бы ни открылся первым: приложение или окно автозаполнения (ADR 0014).
 * Автоблокировка тоже здесь, а не в layout: на Android окно приложения закрывают, а процесс с открытым хранилищем остаётся.
 */
export function installOnce(): void {
  if (installed) return;
  installed = true;
  installSync();   // сохранения идут через движок синка, разблокировка запускает синк, блокировка — гасит
  installSiteIcons();
  autolock.start();
}
