// Android: Storage Access Framework из expo-file-system (legacy). Разрешение на папку постоянное (takePersistableUriPermission в модуле).
import { StorageAccessFramework as SAF } from 'expo-file-system/legacy';
import type { FolderFs } from './vaultLocation';

export const expoFolderFs: FolderFs = {
  available: true,
  async pick() {
    const r = await SAF.requestDirectoryPermissionsAsync();
    return r.granted ? r.directoryUri : null;
  },
  list: (dir) => SAF.readDirectoryAsync(dir),
  create: (dir, name) => SAF.createFileAsync(dir, name, 'application/octet-stream'),
  read: (uri) => SAF.readAsStringAsync(uri),
  write: (uri, content) => SAF.writeAsStringAsync(uri, content),
  remove: (uri) => SAF.deleteAsync(uri, { idempotent: true }),
};
