// Генератор фраз из слов (SECURITY.md §5). Отдельный модуль: список слов (~62 КБ) попадает только в те сборки, где фразы нужны.
import { EFF_LARGE_WORDLIST } from './effWordlist';
import {
  DEFAULT_PASSWORD_OPTIONS, generatePassword, passwordEntropyBits, uniformInt, type PasswordOptions, type Sodium,
} from './sanduq';

/** Допустимые разделители. Букв и цифр среди них нет: иначе разные выборы могли бы дать одну и ту же фразу. */
export const PASSPHRASE_SEPARATORS = ['-', '.', '_', ' ', ''] as const;
export type PassphraseSeparator = (typeof PASSPHRASE_SEPARATORS)[number];

export interface PassphraseOptions {
  words: number;
  separator: PassphraseSeparator;
  /** Каждое слово — с заглавной буквы (для правил сайтов; случайности не добавляет). */
  capitalize: boolean;
  /** Случайная цифра в конце случайного слова. */
  digit: boolean;
}

/** Меньше 5 слов (64 бита) — «слабый» по шкале приложения, поэтому не предлагаем. */
export const PASSPHRASE_LIMITS = { minWords: 5, maxWords: 12 } as const;
/** 6 слов — 77,5 бита, с цифрой — 83,5. */
export const DEFAULT_PASSPHRASE_OPTIONS: Readonly<PassphraseOptions> = {
  words: 6, separator: '-', capitalize: true, digit: true,
};

/** Указание авторства по CC BY 3.0: показывают клиенты, потому что комментарий в effWordlist.ts сборщики вырезают. */
export const WORDLIST_ATTRIBUTION = 'Список слов для фраз: EFF Large Wordlist, © Electronic Frontier Foundation (eff.org/dice), '
  + 'лицензия CC BY 3.0 US (creativecommons.org/licenses/by/3.0/us); номера для кубиков убраны.';

let cache: readonly string[] | null = null;
/** 7776 = 6⁵ слов; ни одно не является началом другого, поэтому фраза однозначна и без разделителя. */
export function passphraseWords(): readonly string[] {
  return (cache ??= EFF_LARGE_WORDLIST.trim().split(/\s+/));
}

function resolve(options: Partial<PassphraseOptions>): PassphraseOptions {
  const o = { ...DEFAULT_PASSPHRASE_OPTIONS, ...options };
  if (!Number.isInteger(o.words) || o.words < PASSPHRASE_LIMITS.minWords || o.words > PASSPHRASE_LIMITS.maxWords)
    throw new RangeError(`Word count must be ${PASSPHRASE_LIMITS.minWords}–${PASSPHRASE_LIMITS.maxWords}.`);
  if (!PASSPHRASE_SEPARATORS.includes(o.separator)) throw new RangeError('Unknown separator.');
  return o;
}

/** Точная энтропия выбора: слова независимы и равновероятны; цифра даёт log2(10 × число мест). Регистр и разделитель — 0 бит. */
export function passphraseEntropyBits(options: Partial<PassphraseOptions> = {}): number {
  const o = resolve(options);
  return o.words * Math.log2(passphraseWords().length) + (o.digit ? Math.log2(10 * o.words) : 0);
}

export function generatePassphrase(s: Sodium, options: Partial<PassphraseOptions> = {}): string {
  const o = resolve(options);
  const list = passphraseWords();
  const words = Array.from({ length: o.words }, () => list[uniformInt(s, list.length)]!);
  const out = o.capitalize ? words.map(w => w[0]!.toUpperCase() + w.slice(1)) : words;
  if (o.digit) out[uniformInt(s, out.length)] += String(uniformInt(s, 10));
  return out.join(o.separator);
}

// ---------- общий генератор: пароль или фраза ----------
/** Параметры обоих видов хранятся рядом: при переключении туда и обратно выбор не теряется. */
export interface GeneratorOptions {
  kind: 'password' | 'passphrase';
  password: PasswordOptions;
  passphrase: PassphraseOptions;
}

export const DEFAULT_GENERATOR_OPTIONS: Readonly<GeneratorOptions> = {
  kind: 'password', password: DEFAULT_PASSWORD_OPTIONS, passphrase: DEFAULT_PASSPHRASE_OPTIONS,
};

export const generateSecret = (s: Sodium, o: GeneratorOptions): string =>
  (o.kind === 'passphrase' ? generatePassphrase(s, o.passphrase) : generatePassword(s, o.password));

export const generatorEntropyBits = (o: GeneratorOptions): number =>
  (o.kind === 'passphrase' ? passphraseEntropyBits(o.passphrase) : passwordEntropyBits(o.password));
