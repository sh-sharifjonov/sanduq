// Worker-side logic (plain module, tested directly). Never log or store a password or a recovery code.
import { NoRecoveryCodeError, Vault, VaultFormatError, WrongPasswordError, type Sodium } from 'sanduq-core/src/sanduq';

export type VaultJob =
  | { op: 'create'; password: string; recoveryCode?: string | null }
  | { op: 'open'; password: string; json: string }
  /**
   * Any slot change (ADR 0008 §1): the current file is opened with `password`, then rotated.
   * `confirmCode`: the old recovery code must open the slot first (keeping the code on a password change).
   */
  | { op: 'rotate'; json: string; password: string; newPassword: string; recoveryCode: string | null; confirmCode?: string }
  /** «Забыли пароль?»: the code opens the file, then a mandatory rotation with a new password and a new code. */
  | { op: 'recover'; json: string; code: string; newPassword: string; newCode: string };

export type VaultJobError = 'wrong-password' | 'wrong-code' | 'no-code' | 'format' | 'failed';
export type VaultJobResult =
  | { ok: true; json: string; key: Uint8Array }
  | { ok: false; error: VaultJobError };

function run(sodium: Sodium, job: VaultJob, hold: (v: Vault) => void): Vault {
  switch (job.op) {
    case 'create': return Vault.create(sodium, job.password, undefined, undefined, job.recoveryCode ?? null);
    case 'open': return Vault.open(sodium, job.json, job.password);
    case 'rotate': {
      const v = Vault.open(sodium, job.json, job.password);
      hold(v);
      if (job.confirmCode !== undefined && !v.checkRecoveryCode(job.confirmCode)) throw new WrongCodeError();
      v.rotate(job.newPassword, job.recoveryCode);
      return v;
    }
    case 'recover': {
      const v = Vault.openWithRecoveryCode(sodium, job.json, job.code);
      hold(v);
      v.rotate(job.newPassword, job.newCode);
      return v;
    }
  }
}
class WrongCodeError extends Error {}

/** Runs Argon2 (inside Vault.create/open/rotate) and returns only the encrypted file and a copy of the vault key. */
export function runVaultJob(sodium: Sodium, job: VaultJob): VaultJobResult {
  let vault = null as Vault | null; // also set by `hold` inside run()
  try {
    vault = run(sodium, job, (v) => { vault = v; });
    return { ok: true, json: vault.save(), key: vault.exportVaultKey() };
  } catch (e) {
    const wrong: VaultJobError = job.op === 'recover' ? 'wrong-code' : 'wrong-password';
    return { ok: false, error:
      e instanceof WrongCodeError ? 'wrong-code'
      : e instanceof WrongPasswordError ? wrong
      : e instanceof NoRecoveryCodeError ? 'no-code'
      // A malformed code is caught by normalizeRecoveryCode before Argon2.
      : e instanceof RangeError && job.op === 'recover' ? 'wrong-code'
      : e instanceof VaultFormatError ? 'format' : 'failed' };
  } finally {
    vault?.lock(); // zeroes the worker's vault key
  }
}
