// Самопроверка на устройстве: открыть встроенный вектор от C# и замерить Argon2id (ROADMAP M4, пп. 2–3).
import { Vault, type Sodium } from '../../../../packages/core/src/sanduq';
import vaultFile from '../../../../test-vectors/vault-from-csharp.json';
import expected from '../../../../test-vectors/vault-from-csharp.expected.json';

export interface SelfCheckResult {
  ok: boolean;
  /** Время Vault.open целиком (≈ Argon2id), мс. */
  argonMs: number;
  kdf: { ops: number; mem: number };
  detail: string;
}

export function runSelfCheck(s: Sodium, now: () => number = Date.now): SelfCheckResult {
  const kdf = { ops: vaultFile.kdf.ops, mem: vaultFile.kdf.mem };
  const t0 = now();
  try {
    const v = Vault.open(s, JSON.stringify(vaultFile), expected.password);
    const argonMs = now() - t0;
    const same = JSON.stringify(v.allEntries) === JSON.stringify(expected.entries)
      && JSON.stringify(v.allFolders) === JSON.stringify(expected.folders);
    v.lock();
    return { ok: same, argonMs, kdf, detail: same ? `${expected.entries.length} записей, ${expected.folders.length} папок` : 'данные не совпали с ожидаемыми' };
  } catch (e) {
    return { ok: false, argonMs: now() - t0, kdf, detail: e instanceof Error ? e.name : 'ошибка' };
  }
}
