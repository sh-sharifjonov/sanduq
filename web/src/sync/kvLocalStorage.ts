// Browser copy of the vault: ONLY the encrypted file and the non-secret SyncState (SECURITY.md §4.2).
// The IndexedDB part is a thin key-value adapter; the rest is plain logic and testable without IndexedDB.
import { EMPTY_SYNC_STATE, type LocalVaultStorage, type SyncState } from 'sanduq-sync/src/syncTypes';

export interface KeyValue {
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<void>;
}

const VAULT_KEY = 'vault.sanduq';
const STATE_KEY = 'sync-state';

function parseState(raw: unknown): SyncState {
  try {
    const o = JSON.parse(String(raw)) as Partial<Record<keyof SyncState, unknown>>;
    const s = (v: unknown) => (typeof v === 'string' ? v : null);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return { remoteFileId: s(o.remoteFileId), lastSyncedVersion: n(o.lastSyncedVersion), lastSyncedAt: s(o.lastSyncedAt), dirty: o.dirty === true };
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
}

/** A vault file just taken from Drive (or created and uploaded): it becomes the local copy, nothing to upload. */
export async function adoptRemote(
  local: LocalVaultStorage, json: string, info: { fileId: string; version: number }, now = Date.now(),
): Promise<void> {
  await local.write(json);
  await local.writeState({ remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: new Date(now).toISOString(), dirty: false });
}
