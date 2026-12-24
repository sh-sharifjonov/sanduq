// What the extension keeps (ADR 0011). storage.local (disk): the encrypted file as it lies in Drive and the lock setting.
// storage.session (browser memory, extension pages only, gone with the browser): the vault key, the Google token, the e-mail.
// Never the master password, never decrypted entries. Never log any of it.
import { Vault } from 'sanduq-core/src/sanduq';
import { GoogleDriveRemote, type TokenProvider } from 'sanduq-sync/src/GoogleDriveRemote';
import { RemoteStorageError } from 'sanduq-sync/src/syncTypes';
import { GoogleAuthError, type GoogleAuthReason } from '../src/google/GoogleAuth';
import { getSodium, type VaultService } from '../src/vault/vaultService';

export const DEFAULT_LOCK_MIN = 15;

export type SyncError = GoogleAuthReason | 'no-file' | 'bad-file' | 'offline' | 'revoked' | 'failed';

export interface LocalData {
  json?: string;
  /** Unix ms of the last download. */
  syncedAt?: number;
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

/** «Выйти»: nothing of this vault stays in the browser. */
export async function signOut(): Promise<void> {
  await chrome.storage.session.clear();
  await chrome.storage.local.clear();
}

/** The open vault, or null when locked. A key that no longer fits (password changed on another device) locks. */
export async function openVault(): Promise<Vault | null> {
  const [{ json }, { key }] = await Promise.all([local.get(), session.get()]);
  if (!json || !key) return null;
  const bytes = new Uint8Array(key);
  try {
    return Vault.openWithKey(await getSodium(), json, bytes);
  } catch {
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

/** Drive → the encrypted copy. The old copy stays when anything goes wrong. Read only: the extension never writes to Drive. */
export async function download(): Promise<void> {
  const remote = new GoogleDriveRemote(tokens);
  if (!(await remote.getInfo())) throw new SyncFailure('no-file');
  const { json } = await remote.download();
  let format: unknown;
  try { format = (JSON.parse(json) as { format?: unknown }).format; } catch { /* not JSON: refused below */ }
  if (format !== 'sanduq') throw new SyncFailure('bad-file');
  await local.set({ json, syncedAt: Date.now() });
  await session.remove('error');
}

export class SyncFailure extends Error {
  constructor(readonly reason: SyncError) { super(reason); }
}

export function reasonOf(e: unknown): SyncError {
  if (e instanceof SyncFailure || e instanceof GoogleAuthError) return e.reason;
  if (e instanceof RemoteStorageError) return e.kind === 'transient' ? 'offline' : e.kind === 'forbidden' ? 'revoked' : 'needs-user-gesture';
  return 'failed';
}
