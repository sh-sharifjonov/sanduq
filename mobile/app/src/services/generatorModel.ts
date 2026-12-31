// Логика экрана генератора: только состояние параметров; сама генерация и энтропия — из ядра.
import {
  DEFAULT_PASSWORD_OPTIONS, PASSWORD_LIMITS, generatePassword, passwordEntropyBits,
  type PasswordOptions, type Sodium,
} from '../../../../packages/core/src/sanduq';
import {
  DEFAULT_GENERATOR_OPTIONS, PASSPHRASE_LIMITS, generateSecret, type GeneratorOptions, type PassphraseOptions, type PassphraseSeparator,
} from '../../../../packages/core/src/passphrase';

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

// ---------- пароль или фраза ----------
export const KIND_LABELS: Record<GeneratorOptions['kind'], string> = { password: 'Пароль', passphrase: 'Фраза' };
export const SEPARATOR_LABELS: Record<PassphraseSeparator, string> = { '-': '-', '.': '.', '_': '_', ' ': 'пробел', '': 'без' };
/** Для скринридера: знаки препинания он читает не всегда. */
export const SEPARATOR_NAMES: Record<PassphraseSeparator, string> = {
  '-': 'Разделитель: дефис', '.': 'Разделитель: точка', '_': 'Разделитель: подчёркивание', ' ': 'Разделитель: пробел', '': 'Без разделителя',
};

export const initialGenerator = (): GeneratorOptions => DEFAULT_GENERATOR_OPTIONS;

export const setWords = (o: PassphraseOptions, words: number): PassphraseOptions =>
  ({ ...o, words: Math.min(PASSPHRASE_LIMITS.maxWords, Math.max(PASSPHRASE_LIMITS.minWords, words)) });

export const generateFor = (s: Sodium, o: GeneratorOptions): string => generateSecret(s, o);
