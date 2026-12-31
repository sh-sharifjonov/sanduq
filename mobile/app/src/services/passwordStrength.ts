// Локальная оценка стойкости мастер-пароля (SECURITY.md §2, без сети).
// Порт удалённого C# PasswordStrength.cs — держать в соответствии с web/src/passwordStrength.ts.
export const MIN_MASTER_PASSWORD_LENGTH = 12;
/** Рядом с полем нового мастер-пароля: длинная подпись поля на узком экране обрезается. */
export const MIN_PASSWORD_HINT = `от ${MIN_MASTER_PASSWORD_LENGTH} символов`;

export type StrengthLevel = 'none' | 'weak' | 'medium' | 'strong';

const COMMON_FRAGMENTS = [
  'password', 'passw0rd', 'qwerty', 'йцукен', '123456', '111111', 'abc123', 'admin', 'letmein',
  'welcome', 'iloveyou', 'monkey', 'dragon', 'пароль', 'sanduq',
];

export function estimateBits(password: string): number {
  let lower = false, upper = false, digit = false, symbol = false, other = false;
  for (let i = 0; i < password.length; i++) {
    const c = password.charCodeAt(i);
    if (c >= 97 && c <= 122) lower = true;
    else if (c >= 65 && c <= 90) upper = true;
    else if (c >= 48 && c <= 57) digit = true;
    else if (c < 128) symbol = true;
    else other = true;
  }
  let pool = 0;
  if (lower) pool += 26;
  if (upper) pool += 26;
  if (digit) pool += 10;
  if (symbol) pool += 33;
  if (other) pool += 66;

  let effective = 0;
  for (let i = 0; i < password.length; i++) {
    if (i > 0 && (password[i] === password[i - 1]
      || Math.abs(password.charCodeAt(i) - password.charCodeAt(i - 1)) === 1)) effective += 0.25;
    else effective += 1;
  }
  const lowered = password.toLowerCase();
  for (const f of COMMON_FRAGMENTS) if (lowered.includes(f)) effective -= f.length * 0.75;

  const distinct = new Set(password.split('')).size;
  effective = Math.min(effective, distinct * 2);
  return Math.max(0, effective) * Math.log2(Math.max(pool, 1));
}

/** Сегменты индикатора (1–4) для известного числа бит: одна шкала для оценки по тексту и для фразы генератора. */
export const scoreOfBits = (bits: number): number => (bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4);
export const levelOfScore = (score: number): StrengthLevel => (score <= 2 ? 'weak' : score === 3 ? 'medium' : 'strong');

/** Число сегментов индикатора (0–4). */
export function strengthScore(password: string): number {
  return password ? scoreOfBits(estimateBits(password)) : 0;
}

export function strengthLevel(password: string): StrengthLevel {
  if (!password) return 'none';
  if (password.length < MIN_MASTER_PASSWORD_LENGTH) return 'weak';
  return levelOfScore(strengthScore(password));
}
