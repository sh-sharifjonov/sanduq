// Worker-side logic (plain module, tested directly). Never log or store the password.
import { Vault, VaultFormatError, WrongPasswordError, type Sodium } from 'sanduq-core/src/sanduq';

export type VaultJob =
  | { op: 'create'; password: string }
  | { op: 'open'; password: string; json: string };

export type VaultJobError = 'wrong-password' | 'format' | 'failed';
export type VaultJobResult =
  | { ok: true; json: string; key: Uint8Array }
  | { ok: false; error: VaultJobError };

/** Runs Argon2 (inside Vault.create/open) and returns only the encrypted file and a copy of the vault key. */
export function runVaultJob(sodium: Sodium, job: VaultJob): VaultJobResult {
  let vault: Vault | null = null;
  try {
    vault = job.op === 'create' ? Vault.create(sodium, job.password) : Vault.open(sodium, job.json, job.password);
    return { ok: true, json: vault.save(), key: vault.exportVaultKey() };
  } catch (e) {
    return { ok: false, error: e instanceof WrongPasswordError ? 'wrong-password' : e instanceof VaultFormatError ? 'format' : 'failed' };
  } finally {
    vault?.lock(); // zeroes the worker's vault key
  }
}
