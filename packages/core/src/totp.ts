// TOTP (RFC 6238 / RFC 4226), ADR 0008 §4. Поле записи `totp` — строка otpauth://totp/… или "".
// Без React/Expo/DOM; HMAC — @noble/hashes. Секреты и коды не логируются и не попадают в сообщения ошибок.
import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/sha1.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export interface TotpParams {
  secret: Uint8Array;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
  /** Метка и издатель — только для показа. */
  label: string;
  issuer: string;
}

export type TotpParse = { ok: true; params: TotpParams } | { ok: false; error: string };

/** Ошибка ввода для UI: сообщение не содержит секрета. */
export class TotpError extends Error {}

const ALGOS: Record<TotpAlgorithm, typeof sha1> = { SHA1: sha1, SHA256: sha256, SHA512: sha512 };
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DEFAULT_LABEL = 'Sanduq';

/** RFC 4648 base32; регистр, пробелы, дефисы и `=` допускаются на входе. Недопустимый символ или пустой секрет → null. */
export function base32Decode(input: string): Uint8Array | null {
  const s = input.replace(/[\s=-]/g, '').toUpperCase();
  if (!s) return null;
  const out: number[] = [];
  let bits = 0, acc = 0;
  for (const ch of s) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); acc &= (1 << bits) - 1; }
  }
  return out.length ? new Uint8Array(out) : null;
}

export function base32Encode(bytes: Uint8Array): string {
  let out = '', bits = 0, acc = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += B32[(acc >> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + B32[(acc << (5 - bits)) & 31] : out;
}

function dec(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}

function intParam(v: string | undefined, def: number, min: number, max: number, name: string): number {
  if (v === undefined || v === '') return def;
  if (!/^\d+$/.test(v)) throw new TotpError(`TOTP: ${name} должен быть целым числом`);
  const n = Number(v);
  if (n < min || n > max) throw new TotpError(`TOTP: ${name} должен быть от ${min} до ${max}`);
  return n;
}

function parseStrict(uri: string): TotpParams {
  const m = /^otpauth:\/\/([^/?#]*)\/?([^?#]*)(?:\?([^#]*))?/i.exec(uri.trim());
  if (!m) throw new TotpError('TOTP: ожидается otpauth://totp/… или base32-секрет');
  const type = m[1].toLowerCase();
  if (type === 'hotp') throw new TotpError('TOTP: HOTP не поддерживается');
  if (type === 'steam') throw new TotpError('TOTP: Steam Guard не поддерживается');
  if (type !== 'totp') throw new TotpError('TOTP: поддерживается только otpauth://totp');
  const q = new Map<string, string>();
  for (const pair of (m[3] ?? '').split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = dec(i < 0 ? pair : pair.slice(0, i)).toLowerCase();
    if (!q.has(k)) q.set(k, dec(i < 0 ? '' : pair.slice(i + 1)));
  }
  if (q.get('encoder') === 'steam') throw new TotpError('TOTP: Steam Guard не поддерживается');
  const secret = base32Decode(q.get('secret') ?? '');
  if (!secret) throw new TotpError('TOTP: секрет не является корректным base32');
  const algorithm = (q.get('algorithm') ?? 'SHA1').toUpperCase();
  if (!(algorithm in ALGOS)) throw new TotpError('TOTP: algorithm должен быть SHA1, SHA256 или SHA512');
  const digits = intParam(q.get('digits'), 6, 6, 8, 'digits');
  const period = intParam(q.get('period'), 30, 1, 300, 'period');
  return { secret, algorithm: algorithm as TotpAlgorithm, digits, period, label: dec(m[2]), issuer: q.get('issuer') ?? '' };
}

/** Терпимое чтение для показа: не бросает; сохранённую строку не меняет. Пустая строка → ok:false (нет TOTP). */
export function parseTotp(stored: string): TotpParse {
  try {
    return { ok: true, params: parseStrict(stored) };
  } catch (e) {
    return { ok: false, error: e instanceof TotpError ? e.message : 'TOTP не распознан' };
  }
}

/**
 * Нормализация при вводе: "" → ""; голый base32 → otpauth://totp/Sanduq?secret=…;
 * otpauth://totp/… → каноничная строка (секрет в верхнем регистре, без `=`, не-умолчания явно).
 * Бросает TotpError с текстом для UI.
 */
export function normalizeTotpInput(input: string): string {
  const t = input.trim();
  if (!t) return '';
  if (!/^otpauth:/i.test(t)) {
    const secret = base32Decode(t);
    if (!secret) throw new TotpError('TOTP: секрет не является корректным base32');
    return `otpauth://totp/${DEFAULT_LABEL}?secret=${base32Encode(secret)}`;
  }
  return totpUri(parseStrict(t));
}

/** Каноничная строка для поля `totp`. */
export function totpUri(p: TotpParams): string {
  let u = `otpauth://totp/${encodeURIComponent(p.label || DEFAULT_LABEL)}?secret=${base32Encode(p.secret)}`;
  if (p.issuer) u += `&issuer=${encodeURIComponent(p.issuer)}`;
  if (p.algorithm !== 'SHA1') u += `&algorithm=${p.algorithm}`;
  if (p.digits !== 6) u += `&digits=${p.digits}`;
  if (p.period !== 30) u += `&period=${p.period}`;
  return u;
}

export interface TotpCode {
  code: string;
  /** Секунд до смены кода (1..period). */
  secondsRemaining: number;
  period: number;
}

/** Код RFC 6238 для момента `nowMs` (Date.now() по умолчанию). */
export function totpCodeFor(p: TotpParams, nowMs: number = Date.now()): TotpCode {
  const t = Math.floor(nowMs / 1000);
  const counter = Math.floor(t / p.period);
  const msg = new Uint8Array(8);
  const dv = new DataView(msg.buffer);
  dv.setUint32(0, Math.floor(counter / 0x100000000));
  dv.setUint32(4, counter >>> 0);
  const h = hmac(ALGOS[p.algorithm], p.secret, msg);
  const o = h[h.length - 1] & 0x0f;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return {
    code: String(bin % 10 ** p.digits).padStart(p.digits, '0'),
    secondsRemaining: p.period - (t % p.period),
    period: p.period,
  };
}

/** Удобная обёртка для UI: сохранённая строка → код, либо null, если пусто или не распознано. */
export function totpCode(stored: string, nowMs?: number): TotpCode | null {
  const r = parseTotp(stored);
  return r.ok ? totpCodeFor(r.params, nowMs) : null;
}
