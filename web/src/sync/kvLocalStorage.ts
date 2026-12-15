// Browser copy of the vault: ONLY the encrypted file and the non-secret SyncState (SECURITY.md §4.2).
// The IndexedDB part is a thin key-value adapter; the rest is plain logic and testable without IndexedDB.
import { EMPTY_SYNC_STATE, type LocalVaultStorage, type SyncState } from 'sanduq-sync/src/syncTypes';

export interface KeyValue {
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<void>;
  delete?(key: string): Promise<void>;
}

const VAULT_KEY = 'vault.sanduq';
const STATE_KEY = 'sync-state';

function parseState(raw: unknown): SyncState {
  try {
    const o = JSON.parse(String(raw)) as Partial<Record<keyof SyncState, unknown>>;
    const s = (v: unknown) => (typeof v === 'string' ? v : null);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const r = o.rotation as { uploadedAt?: unknown; purge?: unknown } | null | undefined;
    const rotation = r && typeof r === 'object' && typeof r.purge === 'boolean' ? { uploadedAt: n(r.uploadedAt), purge: r.purge } : null;
    return { remoteFileId: s(o.remoteFileId), lastSyncedVersion: n(o.lastSyncedVersion), lastSyncedAt: s(o.lastSyncedAt), dirty: o.dirty === true, ...(rotation ? { rotation } : {}) };
  } catch {
    return EMPTY_SYNC_STATE;
  }
}

export class KvLocalVaultStorage implements LocalVaultStorage {
  constructor(private readonly kv: KeyValue) {}
  async read(): Promise<string | null> {
    const v = await this.kv.get(VAULT_KEY);
    return typeof v === 'string' ? v : null;
  }
  write(json: string): Promise<void> { return this.kv.set(VAULT_KEY, json); }
  async readState(): Promise<SyncState> {
    const v = await this.kv.get(STATE_KEY);
    return v === undefined ? EMPTY_SYNC_STATE : parseState(v);
  }
  writeState(state: SyncState): Promise<void> { return this.kv.set(STATE_KEY, JSON.stringify(state)); }
  /** Drive-only web: the encrypted copy of unsent edits goes away once Drive has them. */
  async deleteVault(): Promise<void> { await this.kv.delete?.(VAULT_KEY); }
}

/**
 * Primary storage (IndexedDB) with an in-memory fallback. When the browser refuses storage (private mode, blocked),
 * everything moves to memory for the rest of the tab, so SyncEngine still sees dirty edits and uploads them to Drive.
 * `degraded` tells the UI that no browser copy exists (offline open is impossible).
 */
export class FallbackLocalStorage implements LocalVaultStorage {
  degraded = false;
  private readonly memory = new KvLocalVaultStorage(memoryKeyValue());
  constructor(private readonly primary: LocalVaultStorage) {}
  private async run<T>(op: (s: LocalVaultStorage) => Promise<T>): Promise<T> {
    if (!this.degraded) {
      try { return await op(this.primary); } catch { this.degraded = true; }
    }
    return op(this.memory);
  }
  read() { return this.run((s) => s.read()); }
  write(json: string) { return this.run((s) => s.write(json)); }
  readState() { return this.run((s) => s.readState()); }
  writeState(state: SyncState) { return this.run((s) => s.writeState(state)); }
  deleteVault() { return this.run(async (s) => { await s.deleteVault?.(); }); }
}

export function memoryKeyValue(): KeyValue {
  const data = new Map<string, string>();
  return { get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) };
}

/** A vault file just taken from Drive (or created and uploaded): it becomes the local copy, nothing to upload. */
export async function adoptRemote(
  local: LocalVaultStorage, json: string, info: { fileId: string; version: number }, now = Date.now(), keepFile = true,
): Promise<void> {
  if (keepFile) await local.write(json); // false (Drive-only web): only the non-secret sync state is stored
  await local.writeState({ remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: new Date(now).toISOString(), dirty: false });
}
