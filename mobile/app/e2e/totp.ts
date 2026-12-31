import { parseTotp, totpCodeFor } from '../../../packages/core/src/totp';

/** Код сейчас и в предыдущем интервале: между чтением с экрана и сравнением интервал мог смениться. */
export function totpCode(stored: string): string[] {
  const parsed = parseTotp(stored);
  if (!parsed.ok) throw new Error('TOTP not recognised.');
  return [Date.now(), Date.now() - 30_000].map((at) => totpCodeFor(parsed.params, at).code);
}
