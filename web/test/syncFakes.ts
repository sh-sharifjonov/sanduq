import type { Vault } from 'sanduq-core/src/sanduq';
import { EMPTY_SYNC_STATE, type OldRevisions, type RemoteVersion, type SyncResult, type SyncState, type VersionList, type VersionOpen } from 'sanduq-sync/src/syncTypes';
import type { VaultOpener } from 'sanduq-sync/src/SyncEngine';
import { vi } from 'vitest';
import type { KeyValue } from '../src/sync/kvLocalStorage';
import { KvLocalVaultStorage } from '../src/sync/kvLocalStorage';
import type { EnginePort } from '../src/sync/SyncController';

export function memoryKv(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) };
}

export const memoryLocal = () => new KvLocalVaultStorage(memoryKv());

/** Records calls; `result` is what the next sync returns. */
export function fakeEngine(result: SyncResult = { status: 'upToDate' }) {
  const calls: string[] = [];
  const state = { result };
  return {
    state,
    calls,
    saveLocal: vi.fn(async (_v: Vault) => void calls.push('saveLocal')),
    sync: vi.fn(async (_v: Vault): Promise<SyncResult> => (calls.push('sync'), state.result)),
    getState: vi.fn(async (): Promise<SyncState> => EMPTY_SYNC_STATE),
    mergeWithPassword: vi.fn(async (_v: Vault, _json: string, _pw: string, _s?: AbortSignal, _o?: VaultOpener): Promise<SyncResult> => (calls.push('mergeWithPassword'), state.result)),
    recreateRemote: vi.fn(async (_v: Vault): Promise<SyncResult> => (calls.push('recreateRemote'), state.result)),
    overwriteRemote: vi.fn(async (_v: Vault): Promise<SyncResult> => (calls.push('overwriteRemote'), state.result)),
    repairRemote: vi.fn(async (_v: Vault): Promise<SyncResult> => (calls.push('repairRemote'), state.result)),
    listVersions: vi.fn(async (): Promise<VersionList> => ({ status: 'ok', versions: [] })),
    openVersion: vi.fn(async (_v: Vault | null, _version: RemoteVersion, _pw?: string, _s?: AbortSignal, _o?: VaultOpener): Promise<VersionOpen> => ({ status: 'gone' })),
    adoptVersion: vi.fn(async (_v: Vault, _version: RemoteVersion): Promise<void> => void calls.push('adoptVersion')),
    downloadRemote: vi.fn(async (): Promise<string | null> => (calls.push('downloadRemote'), null)),
    discardLocalIfClean: vi.fn(async (): Promise<boolean> => (calls.push('discardLocalIfClean'), true)),
    saveRotated: vi.fn(async (_v: Vault, _purge: boolean): Promise<void> => void calls.push('saveRotated')),
    oldRevisions: vi.fn(async (): Promise<OldRevisions | null> => null),
    deleteOldRevisions: vi.fn(async (): Promise<void> => void calls.push('deleteOldRevisions')),
    openRemote: vi.fn(async (_pw: string, _s?: AbortSignal, _o?: VaultOpener): Promise<Vault | null> => (calls.push('openRemote'), null)),
  } satisfies EnginePort & { state: { result: SyncResult }; calls: string[] };
}
