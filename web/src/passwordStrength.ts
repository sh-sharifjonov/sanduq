// Local master-password strength hint (SECURITY.md §2, port of Sanduq.App PasswordStrength.cs). No network; a hint only.
export type StrengthLevel = 'none' | 'weak' | 'medium' | 'strong';

const MIN_LENGTH = 12;
const COMMON = ['password', 'passw0rd', 'qwerty', 'йцукен', '123456', '111111', 'abc123', 'admin', 'letmein',
  'welcome', 'iloveyou', 'monkey', 'dragon', 'пароль', 'sanduq'];

function bits(pw: string): number {
  let pool = 0;
  let lower = false, upper = false, digit = false, symbol = false, other = false;
  for (const c of pw) {
    if (c >= 'a' && c <= 'z') lower = true;
    else if (c >= 'A' && c <= 'Z') upper = true;
    else if (c >= '0' && c <= '9') digit = true;
    else if (c.charCodeAt(0) < 128) symbol = true;
    else other = true;
  }
  if (lower) pool += 26;
  if (upper) pool += 26;
  if (digit) pool += 10;
  if (symbol) pool += 33;
  if (other) pool += 66;
  let effective = 0;
  for (let i = 0; i < pw.length; i++) {
    effective += i > 0 && Math.abs(pw.charCodeAt(i) - pw.charCodeAt(i - 1)) <= 1 ? 0.25 : 1;
  }
  const lowered = pw.toLowerCase();
  for (const f of COMMON) if (lowered.includes(f)) effective -= f.length * 0.75;
  effective = Math.min(effective, new Set(pw).size * 2);
  return Math.max(0, effective) * Math.log2(Math.max(pool, 1));
}

/** Segments of the indicator, 0–4. */
export function strengthScore(pw: string): number {
  if (!pw) return 0;
  const b = bits(pw);
  return b < 40 ? 1 : b < 60 ? 2 : b < 80 ? 3 : 4;
}

export function strengthLevel(pw: string): StrengthLevel {
  if (!pw) return 'none';
  if ([...pw].length < MIN_LENGTH) return 'weak';
  const s = strengthScore(pw);
  return s <= 2 ? 'weak' : s === 3 ? 'medium' : 'strong';
}
