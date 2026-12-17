// Electron: the local vault copy is a visible `.sanduq` file owned by the main process (UI.md 5.12).
// Same LocalVaultStorage contract as the browser copy; the page never sees or sends a path.
import { EMPTY_SYNC_STATE, type LocalVaultStorage, type SyncState } from 'sanduq-sync/src/syncTypes';
import { KvLocalVaultStorage } from './kvLocalStorage';

/** Preload `sanduqDesktop.vaultFile` (electron/src/preload.cts). Absent in a browser. */
export interface DesktopVaultFile {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
  readState(): Promise<string | null>;
  writeState(json: string): Promise<void>;
  /** Main shows the open dialog and switches to the chosen file; false when cancelled. */
  open(): Promise<boolean>;
  /** Main shows the save dialog, writes the current file there and switches to it; false when cancelled. */
  saveAs(): Promise<boolean>;
  /** New vault: main shows the save dialog and remembers the path (no file yet); 'exists' when a file is already there. */
  chooseNew?(): Promise<boolean | 'exists'>;
  /** Shows the current file in the system file manager. */
  reveal?(): Promise<void>;
  path(): Promise<string | null>;
}

export const desktopVaultFile = (): DesktopVaultFile | undefined =>
  (window as unknown as { sanduqDesktop?: { vaultFile?: DesktopVaultFile } }).sanduqDesktop?.vaultFile;

/**
 * The file is the source of truth. First start with no file yet: the old IndexedDB copy (and its sync state) is
 * written to the file once; the IndexedDB data itself is left alone.
 */
export class ElectronLocalStorage implements LocalVaultStorage {
  private readonly kv: KvLocalVaultStorage;
  private migrating: Promise<void> | null = null;
  constructor(private readonly file: DesktopVaultFile, private readonly legacy?: LocalVaultStorage) {
    this.kv = new KvLocalVaultStorage({
      get: (key) => (key === 'sync-state' ? file.readState() : file.read()).then((v) => v ?? undefined),
      set: (key, value) => (key === 'sync-state' ? file.writeState(value) : file.write(value)),
    });
  }
  private migrate(): Promise<void> {
    return (this.migrating ??= (async () => {
      if (!this.legacy || (await this.file.read()) !== null) return;
      const json = await this.legacy.read().catch(() => null);
      if (json === null) return;
      const state = await this.legacy.readState().catch(() => EMPTY_SYNC_STATE);
      await this.file.write(json);
      await this.kv.writeState(state);
    })().catch((e: unknown) => { this.migrating = null; throw e; }));
  }
  async read(): Promise<string | null> { await this.migrate(); return this.kv.read(); }
  write(json: string): Promise<void> { return this.kv.write(json); }
  async readState(): Promise<SyncState> { await this.migrate(); return this.kv.readState(); }
  writeState(state: SyncState): Promise<void> { return this.kv.writeState(state); }
}
