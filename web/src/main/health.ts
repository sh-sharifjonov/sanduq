// Password health, computed locally from the decrypted entries in memory (UI.md «3.0»). Returns ids and numbers only:
// passwords are compared here and never leave this function (not logged, not put into the DOM or an attribute).
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { strengthLevel } from '../passwordStrength';

export interface Health {
  /** Entries whose password is weak (`strengthLevel` = weak). Empty passwords are skipped. */
  weak: string[];
  /** Entries sharing an exactly equal non-empty password with at least one other entry. */
  reused: string[];
  /** 0–100: share of entries with a password that are neither weak nor reused (100 when there are none). */
  score: number;
}

export function passwordHealth(entries: readonly Pick<VaultEntry, 'id' | 'password'>[]): Health {
  const withPw = entries.filter((e) => e.password !== '');
  const byPw = new Map<string, string[]>();
  for (const e of withPw) byPw.set(e.password, [...(byPw.get(e.password) ?? []), e.id]);
  const reused = [...byPw.values()].filter((ids) => ids.length > 1).flat();
  const weak = withPw.filter((e) => strengthLevel(e.password) === 'weak').map((e) => e.id);
  const bad = new Set([...weak, ...reused]);
  return { weak, reused, score: withPw.length === 0 ? 100 : Math.round(((withPw.length - bad.size) / withPw.length) * 100) };
}
