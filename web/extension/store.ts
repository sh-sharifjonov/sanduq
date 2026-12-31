// What the extension keeps (ADR 0011). storage.local (disk): the encrypted file, the non-secret sync state and the lock setting.
// storage.session (browser memory, extension pages only, gone with the browser): the vault key, the Google token, the e-mail.
// Never the master password, never decrypted entries. Never log any of it.
import { Vault, WrongPasswordError } from 'sanduq-core/src/sanduq';
import { GoogleDriveRemote, type TokenProvider } from 'sanduq-sync/src/GoogleDriveRemote';
import { SyncEngine } from 'sanduq-sync/src/SyncEngine';
import { EMPTY_SYNC_STATE, RemoteStorageError, isSuccess, type SyncResult, type SyncState, type SyncStatus } from 'sanduq-sync/src/syncTypes';
import { GoogleAuthError, type GoogleAuthReason } from '../src/google/GoogleAuth';
import { getSodium, type VaultService } from '../src/vault/vaultService';
import { revokeSites } from './hint';

export const DEFAULT_LOCK_MIN = 15;

export type SyncError = GoogleAuthReason | 'no-file' | 'bad-file' | 'offline' | 'revoked' | 'update-required' | 'needs-password' | 'different-vault' | 'failed';

export interface LocalData {
  json?: string;
  /** `dirty`: an entry saved here is not in Drive yet. */
  sync?: SyncState;
  /** Minutes without mouse and keyboard before the lock; 0 = only when the screen locks or the browser closes. */
  lockMin?: number;
}
export interface SessionData {
  key?: number[];
  token?: { value: string; expiresAt: number };
  email?: string | null;
  /** A sign-in in progress: the callback is ours only with this `state`. */
  signIn?: { state: string; silent: boolean };
  /** Google did not renew the token without the user: no more background tabs until the next sign-in by hand. */
  silentRefused?: boolean;
  error?: SyncError;
}

export const local = {
  get: () => chrome.storage.local.get() as Promise<LocalData>,
  set: (d: LocalData) => chrome.storage.local.set(d),
};
export const session = {
  get: () => chrome.storage.session.get() as Promise<SessionData>,
  set: (d: SessionData) => chrome.storage.session.set(d),
  remove: (...keys: (keyof SessionData)[]) => chrome.storage.session.remove(keys),
};

export const lock = () => session.remove('key');

/** «Выйти»: nothing of this vault stays in the browser, the list of sites with the icon included. */
export async function signOut(): Promise<void> {
  await chrome.storage.session.clear();
  // After a running sync, or it would write the file back.
  await exclusive(async () => { await chrome.storage.session.clear(); await chrome.storage.local.clear(); });
  await revokeSites().catch(() => undefined);
}

/** One reader-writer of the file at a time, across the popup and the service worker. */
const exclusive = <T>(fn: () => Promise<T>): Promise<T> => navigator.locks.request('sanduq-vault', fn) as Promise<T>;

/** The open vault, or null when locked. A key that no longer fits (password changed on another device) locks. */
export async function openVault(): Promise<Vault | null> {
  const [{ json }, { key }] = await Promise.all([local.get(), session.get()]);
  if (!json || !key) return null;
  const bytes = new Uint8Array(key);
  try {
    return Vault.openWithKey(await getSodium(), json, bytes);
  } catch {
    // The file and the key live in two stores: when the password is merged, one is written a moment before the other.
    await new Promise((r) => setTimeout(r, 300));
    const [l, s] = await Promise.all([local.get(), session.get()]);
    if (l.json !== json || s.key?.join() !== key.join()) return openVault();
    await lock();
    return null;
  } finally {
    bytes.fill(0);
  }
}

/** Rejects with VaultOpenError. The password is used once, only the vault key stays (browser memory). */
export async function unlock(json: string, password: string, vaults: VaultService): Promise<void> {
  const vault = await vaults.open(json, password);
  // A v1 file opens with the password only: keep it as v2, the way every client does.
  if ((JSON.parse(json) as { version: number }).version === 1) await local.set({ json: vault.save() });
  const key = vault.exportVaultKey();
  await session.set({ key: [...key] });
  key.fill(0);
  vault.lock();
}

export const tokens: TokenProvider = {
  async getAccessToken() {
    const { token } = await session.get();
    if (token && Date.now() < token.expiresAt) return token.value;
    throw new GoogleAuthError('needs-user-gesture', 'Google session expired; sign in again.');
  },
  async refreshAccessToken(stale) {
    if ((await session.get()).token?.value === stale) await session.remove('token');
    return this.getAccessToken();
  },
};

const remote = new GoogleDriveRemote(tokens);
/** A new engine for every operation: it caches the sync state, and the service worker may be another one by then. */
const engine = () => new SyncEngine({
  remote,
  sodium: getSodium,
  local: {
    read: async () => (await local.get()).json ?? null,
    write: (json) => local.set({ json }),
    readState: async () => (await local.get()).sync ?? EMPTY_SYNC_STATE,
    writeState: (sync) => local.set({ sync }),
  },
});

/** Drive → the encrypted copy. The old copy stays when anything goes wrong. */
async function download(): Promise<void> {
  if (!(await remote.getInfo())) throw new SyncFailure('no-file');
  const { json, info } = await remote.download();
  let format: unknown;
  try { format = (JSON.parse(json) as { format?: unknown }).format; } catch { /* not JSON: refused below */ }
  if (format !== 'sanduq') throw new SyncFailure('bad-file');
  await local.set({ json, sync: { remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: new Date().toISOString(), dirty: false } });
}

const FAILURES: Partial<Record<SyncStatus, SyncError>> = {
  remoteMissing: 'no-file', remoteCorrupted: 'bad-file', updateRequired: 'update-required', offline: 'offline',
  authRequired: 'needs-user-gesture', accessRevoked: 'revoked', differentVault: 'different-vault',
};
const check = (r: SyncResult): void => {
  if (isSuccess(r)) return;
  throw new SyncFailure(r.status === 'needsPassword' ? (r.sameVault ? 'needs-password' : 'different-vault') : FAILURES[r.status] ?? 'failed');
};

/** Nothing to send: take the Drive file. Unsent entries: merge and upload like every client; while locked they wait. */
export const syncVault = (): Promise<void> => exclusive(async () => {
  if (!(await local.get()).sync?.dirty) return download();
  const vault = await openVault();
  if (!vault) return;
  try { check(await engine().sync(vault)); } finally { vault.lock(); }
});

export interface NewLogin { title: string; username: string; password: string; url: string }

/** Into the encrypted copy at once; the upload is syncVault(). `id`: a new password for that entry, the rest stays. False: locked, or the entry is gone. */
export const saveLogin = (login: NewLogin, id?: string): Promise<boolean> => exclusive(async () => {
  const vault = await openVault();
  if (!vault) return false;
  try {
    const old = id === undefined ? undefined : vault.find(id);
    if (id !== undefined && !old) return false;
    if (old) vault.update({ ...old, password: login.password });
    else vault.add(login);
    await engine().saveLocal(vault);
    return true;
  } finally { vault.lock(); }
});

/** The master password was changed elsewhere while entries wait here: the new password opens the Drive file, both are merged. */
export const mergeWithPassword = (password: string): Promise<'ok' | 'wrong'> => exclusive(async () => {
  const vault = await openVault();
  if (!vault) return 'ok';
  try {
    const { json } = await remote.download();
    try { vault.mergeFrom(json, password); } catch (e) {
      if (e instanceof WrongPasswordError) return 'wrong';
      throw new SyncFailure('different-vault');
    }
    const key = vault.exportVaultKey();
    await session.set({ key: [...key] });
    key.fill(0);
    const e = engine();
    await e.saveLocal(vault);
    check(await e.sync(vault));
    return 'ok';
  } finally { vault.lock(); }
});

export class SyncFailure extends Error {
  constructor(readonly reason: SyncError) { super(reason); }
}

export function reasonOf(e: unknown): SyncError {
  if (e instanceof SyncFailure || e instanceof GoogleAuthError) return e.reason;
  if (e instanceof RemoteStorageError) return e.kind === 'transient' ? 'offline' : e.kind === 'forbidden' ? 'revoked' : 'needs-user-gesture';
  return 'failed';
}
