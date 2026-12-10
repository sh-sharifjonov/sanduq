import _sodium from 'libsodium-wrappers-sumo';
import { Vault, generatePassword, type PasswordOptions, type Sodium } from 'sanduq-core/src/sanduq';
import type { VaultJob, VaultJobError, VaultJobResult } from './vaultJob';

export class VaultOpenError extends Error {
  constructor(readonly reason: VaultJobError) {
    super(reason);
    this.name = 'VaultOpenError';
  }
}

export interface VaultService {
  /** New vault: its encrypted file and the open vault. */
  create(password: string): Promise<{ json: string; vault: Vault }>;
  /** Rejects with VaultOpenError('wrong-password' | 'format' | 'failed'). */
  open(json: string, password: string): Promise<Vault>;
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

async function finish(json: string | undefined, res: VaultJobResult): Promise<{ json: string; vault: Vault }> {
  if (!res.ok) throw new VaultOpenError(res.error);
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;
  try {
    return { json: res.json, vault: Vault.openWithKey(s, json ?? res.json, res.key) };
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

export const workerVaultService: VaultService = {
  create: async (password) => finish(undefined, await runInWorker({ op: 'create', password })),
  open: async (json, password) => (await finish(json, await runInWorker({ op: 'open', password, json }))).vault,
};
