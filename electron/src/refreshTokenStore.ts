import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RefreshTokenStore } from 'sanduq-sync/src/GoogleInstalledAuth';

/** The slice of Electron's `safeStorage` we use (faked in tests). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  /** Linux only: 'basic_text' means a hard-coded password, i.e. no real protection. Absent elsewhere. */
  getSelectedStorageBackend?(): string;
  encryptString(plain: string): Buffer;
  decryptString(cipher: Buffer): string;
}

/**
 * Refresh token on disk only when the OS really protects it (DPAPI, Keychain, libsecret/kwallet). Otherwise it lives
 * in memory for this run and the user signs in again next time (SECURITY.md §4.1). Never logs or throws the token.
 */
export class SafeStorageRefreshTokenStore implements RefreshTokenStore {
  private memory: string | null = null;

  constructor(private readonly storage: SafeStorageLike, private readonly file: string) {}

  /** True when the token survives a restart; false means the UI must say the sign-in has to be repeated. */
  get persistent(): boolean {
    return this.storage.isEncryptionAvailable() && this.storage.getSelectedStorageBackend?.() !== 'basic_text';
  }

  async get(): Promise<string | null> {
    if (this.memory !== null) return this.memory;
    if (!this.persistent) return null;
    try {
      this.memory = this.storage.decryptString(await readFile(this.file));
      return this.memory;
    } catch {
      return null; // no file, or it cannot be decrypted (other OS user / keychain reset): sign in again
    }
  }

  async set(token: string): Promise<void> {
    this.memory = token;
    if (!this.persistent) return;
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, this.storage.encryptString(token), { mode: 0o600 });
  }

  async clear(): Promise<void> {
    this.memory = null;
    await rm(this.file, { force: true });
  }
}
