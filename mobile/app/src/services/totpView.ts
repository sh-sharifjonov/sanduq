// Что показать на карточке записи для поля TOTP: чистая функция (время передаётся снаружи).
import { parseTotp, totpCodeFor } from '../../../../packages/core/src/totp';

export type TotpView =
  | { state: 'none' }
  | { state: 'invalid' }
  | { state: 'ok'; code: string; grouped: string; secondsRemaining: number; period: number };

export const TOTP_INVALID_TEXT = 'TOTP не распознан';

/** 6 цифр → «123 456», 8 → «1234 5678»: так код проще читать. */
const group = (c: string) => `${c.slice(0, Math.ceil(c.length / 2))} ${c.slice(Math.ceil(c.length / 2))}`;

export function totpView(stored: string, nowMs: number): TotpView {
  if (stored === '') return { state: 'none' };
  const p = parseTotp(stored);
  if (!p.ok) return { state: 'invalid' };
  const c = totpCodeFor(p.params, nowMs);
  return { state: 'ok', code: c.code, grouped: group(c.code), secondsRemaining: c.secondsRemaining, period: c.period };
}
