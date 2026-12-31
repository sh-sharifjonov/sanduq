import _sodium from 'libsodium-wrappers-sumo';
import { Vault, generatePassword, generateRecoveryCode, type PasswordOptions, type Sodium } from 'sanduq-core/src/sanduq';
import { generateSecret, type GeneratorOptions } from 'sanduq-core/src/passphrase';
import type { VaultJob, VaultJobError, VaultJobResult } from './vaultJob';

export class VaultOpenError extends Error {
  constructor(readonly reason: VaultJobError) {
    super(reason);
    this.name = 'VaultOpenError';
  }
}

export interface RotateRequest {
  /** Current master password: proves the user is at the keyboard and opens the file. */
  password: string;
  newPassword: string;
  /** The code for the slot: the same one (retyped), a new one (generateRecoveryCode) or null (no slot). */
  recoveryCode: string | null;
  /** The old code, checked before the rotation (decision 3: «введите код восстановления»). */
  confirmCode?: string;
}

export interface VaultService {
  /** A fresh recovery code (kept in memory until the kit is confirmed). */
  newCode(): Promise<string>;
  /** New vault: its encrypted file and the open vault. `recoveryCode`: the slot made at once (the kit was shown first). */
  create(password: string, recoveryCode?: string | null): Promise<{ json: string; vault: Vault }>;
  /** Rejects with VaultOpenError('wrong-password' | 'format' | 'failed'). */
  open(json: string, password: string): Promise<Vault>;
  /** Any slot change: the rotated vault (new key) and its file; the caller persists it. Rejects with VaultOpenError('wrong-password' | 'wrong-code' | ...). */
  rotate(json: string, req: RotateRequest): Promise<{ json: string; vault: Vault }>;
  /** «Забыли пароль?»: the code opens the file, the rotation sets the new password and the new code. Rejects with 'wrong-code' / 'no-code'. */
  recover(json: string, code: string, newPassword: string, newCode: string): Promise<{ json: string; vault: Vault }>;
}

/** Argon2 runs in a module worker (never blob:); the main thread gets the key by transfer and wipes its copy. */
function runInWorker(job: VaultJob): Promise<VaultJobResult> {
  const worker = new Worker(new URL('./vault.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<VaultJobResult>((resolve, reject) => {
    worker.onmessage = (ev: MessageEvent<VaultJobResult>) => resolve(ev.data);
    worker.onerror = () => reject(new VaultOpenError('failed'));
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}

async function finish(res: VaultJobResult): Promise<{ json: string; vault: Vault }> {
  if (!res.ok) throw new VaultOpenError(res.error);
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;
  try {
    // res.json, not the input: a v1 file comes back from the worker as v2 (openWithKey reads v2 only).
    return { json: res.json, vault: Vault.openWithKey(s, res.json, res.key) };
  } catch {
    throw new VaultOpenError('format');
  } finally {
    s.memzero(res.key);
  }
}

/** Ready libsodium for the sync engine and the password generator. */
export async function getSodium(): Promise<Sodium> {
  await _sodium.ready;
  return _sodium as unknown as Sodium;
}

/** Only after a vault was opened or created: libsodium is ready by then (the key derivation awaited it). */
export const generateForOpenVault = (options: Partial<PasswordOptions>): string =>
  generatePassword(_sodium as unknown as Sodium, options);

/** The full generator (password or passphrase). The extension uses only the one above, so its popup does not carry the word list. */
export const generateSecretForOpenVault = (options: GeneratorOptions): string =>
  generateSecret(_sodium as unknown as Sodium, options);

/** A fresh recovery code (125 bits, ADR 0008 §2). It lives in memory until the kit is confirmed; never stored or logged. */
export async function newRecoveryCode(): Promise<string> {
  return generateRecoveryCode(await getSodium());
}

export const workerVaultService: VaultService = {
  newCode: newRecoveryCode,
  create: async (password, recoveryCode = null) => finish(await runInWorker({ op: 'create', password, recoveryCode })),
  open: async (json, password) => (await finish(await runInWorker({ op: 'open', password, json }))).vault,
  rotate: async (json, req) => finish(await runInWorker({ op: 'rotate', json, ...req })),
  recover: async (json, code, newPassword, newCode) => finish(await runInWorker({ op: 'recover', json, code, newPassword, newCode })),
};
