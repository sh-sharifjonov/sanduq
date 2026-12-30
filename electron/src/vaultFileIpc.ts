import { BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { trusted } from './secureShell.js';
import { isSanduqPath, type VaultFileStore } from './vaultFile.js';

const FILTERS = [{ name: 'Sanduq', extensions: ['sanduq'] }];

/** Channels are fixed; handlers refuse any frame except the app page. The page never passes a path. */
export function registerVaultFile(store: VaultFileStore): void {
  const on = (name: string, fn: (e: IpcMainInvokeEvent, arg: unknown) => unknown): void => {
    ipcMain.handle(`sanduq:vault:${name}`, (e, arg: unknown) => {
      if (!trusted(e)) throw new Error('rejected');
      return fn(e, arg);
    });
  };
  const win = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) ?? undefined;
  on('read', () => store.read());
  on('write', (_e, json) => store.write(json));
  on('read-state', () => store.readState());
  on('write-state', (_e, s) => store.writeState(s));
  on('path', () => store.path());
  on('open', async (e) => {
    const opts = { properties: ['openFile' as const], filters: FILTERS };
    const w = win(e);
    const r = await (w ? dialog.showOpenDialog(w, opts) : dialog.showOpenDialog(opts));
    const p = r.filePaths[0];
    if (r.canceled || !isSanduqPath(p)) return false;
    await store.switchTo(p);
    return true;
  });
  // New vault: the user picks where it goes. An existing file is never overwritten by a new vault ('exists': open it instead).
  on('choose-new', async (e) => {
    const opts = { defaultPath: await store.path(), filters: FILTERS };
    const w = win(e);
    const r = await (w ? dialog.showSaveDialog(w, opts) : dialog.showSaveDialog(opts));
    if (r.canceled || !r.filePath) return false;
    const target = isSanduqPath(r.filePath) ? r.filePath : `${r.filePath}.sanduq`;
    if (await store.exists(target)) return 'exists';
    await store.setPath(target);
    return true;
  });
  on('reveal', async () => { shell.showItemInFolder(await store.path()); });
  on('save-as', async (e) => {
    const opts = { defaultPath: await store.path(), filters: FILTERS };
    const w = win(e);
    const r = await (w ? dialog.showSaveDialog(w, opts) : dialog.showSaveDialog(opts));
    if (r.canceled || !r.filePath) return false;
    // The dialog may return a name without the extension.
    await store.saveAs(isSanduqPath(r.filePath) ? r.filePath : `${r.filePath}.sanduq`);
    return true;
  });
}
