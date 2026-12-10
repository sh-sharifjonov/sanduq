// Логика экрана генератора: только состояние параметров; сама генерация и энтропия — из ядра.
import {
  DEFAULT_PASSWORD_OPTIONS, PASSWORD_LIMITS, generatePassword, passwordEntropyBits,
  type PasswordOptions, type Sodium,
} from '../../../../packages/core/src/sanduq';

export type CharSetKey = 'lowercase' | 'uppercase' | 'digits' | 'symbols';
export const CHAR_SET_KEYS: readonly CharSetKey[] = ['lowercase', 'uppercase', 'digits', 'symbols'];
export const CHAR_SET_LABELS: Record<CharSetKey, string> = {
  lowercase: 'a–z', uppercase: 'A–Z', digits: '0–9', symbols: '!@#',
};

export const initialOptions = (): PasswordOptions => ({ ...DEFAULT_PASSWORD_OPTIONS });

export function setLength(o: PasswordOptions, length: number): PasswordOptions {
  const n = Number.isFinite(length) ? Math.round(length) : o.length;
  return { ...o, length: Math.min(PASSWORD_LIMITS.maxLength, Math.max(PASSWORD_LIMITS.minLength, n)) };
}

/** Переключить набор. Последний включённый выключить нельзя — ядро такие параметры отвергает. */
export function toggleSet(o: PasswordOptions, key: CharSetKey): PasswordOptions {
  if (o[key] && CHAR_SET_KEYS.filter((k) => o[k]).length === 1) return o;
  return { ...o, [key]: !o[key] };
}

export const toggleExcludeSimilar = (o: PasswordOptions): PasswordOptions => ({ ...o, excludeSimilar: !o.excludeSimilar });

export const entropyOf = (o: PasswordOptions): number => passwordEntropyBits(o);

export type EntropyLevel = 'weak' | 'medium' | 'strong';
export const entropyLevel = (bits: number): EntropyLevel => (bits < 60 ? 'weak' : bits < 90 ? 'medium' : 'strong');

export const regenerate = (s: Sodium, o: PasswordOptions): string => generatePassword(s, o);
