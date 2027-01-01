// QR-коды 2FA: код сайта (otpauth://) и экспорт Google Authenticator (otpauth-migration://), ADR 0016.
// Без React/Expo/DOM. Секреты не попадают в сообщения ошибок. Содержимое QR-кода — недоверенные данные.
import { siteHost, type Vault, type VaultEntry } from './sanduq';
import { parseTotp, totpUri, type TotpAlgorithm } from './totp';

/** Ошибка для UI: сообщение не содержит секрета. */
export class OtpImportError extends Error {}

export interface OtpAccount {
  /** «GitHub»; может быть пустым. */
  issuer: string;
  /** Логин или почта, без издателя. */
  name: string;
  /** Строка для поля записи `totp`. */
  totp: string;
}

/** Аккаунт из экспорта, который Sanduq не может считать: перенести его нельзя, но сказать о нём нужно. */
export interface SkippedAccount { issuer: string; name: string; reason: 'hotp' | 'unsupported' }

/** Один QR-код экспорта. Большой экспорт Google Authenticator делит на несколько. */
export interface OtpExportPart {
  id: number;
  /** С нуля. */
  index: number;
  count: number;
  accounts: OtpAccount[];
  skipped: SkippedAccount[];
}

export type OtpQr = { kind: 'account'; account: OtpAccount } | { kind: 'export'; part: OtpExportPart };

const MAX_QR_LENGTH = 8192;   // в QR-код помещается меньше 4300 символов
const MAX_PARTS = 100;

/** «GitHub:me@example.com» → издатель и логин; явный издатель важнее. */
function split(label: string, issuer: string): { issuer: string; name: string } {
  const at = label.indexOf(':');
  const prefix = at < 0 ? '' : label.slice(0, at).trim();
  // Двоеточие бывает и в самом логине: отрезаем только издателя.
  if (at < 0 || (issuer.trim() !== '' && prefix.toLowerCase() !== issuer.trim().toLowerCase())) return { issuer: issuer.trim(), name: label.trim() };
  return { issuer: issuer.trim() || prefix, name: label.slice(at + 1).trim() };
}

export function readOtpQr(text: string): OtpQr {
  const t = text.trim();
  if (t.length > MAX_QR_LENGTH) throw new OtpImportError('Это не QR-код для входа в два шага.');
  if (/^otpauth-migration:/i.test(t)) return { kind: 'export', part: readExport(t) };
  if (!/^otpauth:/i.test(t)) throw new OtpImportError('Это не QR-код для входа в два шага.');
  const p = parseTotp(t);
  if (!p.ok) throw new OtpImportError(p.error);
  return { kind: 'account', account: { ...split(p.params.label, p.params.issuer), totp: totpUri(p.params) } };
}

// ── Экспорт Google Authenticator: protobuf в base64 ─────────────────────────────────────────────────────────────────

const BROKEN = 'QR-код экспорта повреждён. Отсканируйте его ещё раз.';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function fromBase64(s: string): Uint8Array {
  const body = s.replace(/=+$/, '');
  const out: number[] = [];
  let bits = 0, acc = 0;
  for (const ch of body) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new OtpImportError(BROKEN);
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); acc &= (1 << bits) - 1; }
  }
  return new Uint8Array(out);
}

type Field = { no: number; value: number; bytes: Uint8Array | null };

/** Поля сообщения protobuf; незнакомые типы пропускаются, выход за границы — ошибка. */
function* fields(b: Uint8Array): Generator<Field> {
  let i = 0;
  const varint = (): number => {
    // Умножением, а не сдвигом: сдвиг обрезает до 32 бит.
    for (let n = 0, v = 0; n < 10 && i < b.length; n++) {
      const byte = b[i++]!;
      v += (byte & 0x7f) * 2 ** (7 * n);
      if (byte < 0x80) return v;
    }
    throw new OtpImportError(BROKEN);
  };
  const take = (n: number): Uint8Array => {
    if (n > b.length - i) throw new OtpImportError(BROKEN);
    return b.slice(i, i += n);
  };
  while (i < b.length) {
    const key = varint();
    const no = Math.floor(key / 8), type = key % 8;
    if (type === 0) yield { no, value: varint(), bytes: null };
    else if (type === 2) yield { no, value: 0, bytes: take(varint()) };
    else if (type === 1 || type === 5) take(type === 1 ? 8 : 4);
    else throw new OtpImportError(BROKEN);
  }
}

const utf8 = (b: Uint8Array): string => {
  try { return decodeURIComponent([...b].map((x) => `%${x.toString(16).padStart(2, '0')}`).join('')); } catch { throw new OtpImportError(BROKEN); }
};

// 0 — «не указано»: Google Authenticator понимает это как SHA1, 6 цифр, TOTP. MD5 (4) Sanduq не умеет.
const ALGORITHMS: Record<number, TotpAlgorithm> = { 0: 'SHA1', 1: 'SHA1', 2: 'SHA256', 3: 'SHA512' };
const DIGITS: Record<number, number> = { 0: 6, 1: 6, 2: 8 };
const HOTP = 1;

function readAccount(b: Uint8Array): OtpAccount | SkippedAccount {
  let secret = new Uint8Array(0), label = '', issuer = '', algorithm = 0, digits = 0, type = 0;
  for (const f of fields(b)) {
    if (f.no === 1 && f.bytes) secret = new Uint8Array(f.bytes);
    else if (f.no === 2 && f.bytes) label = utf8(f.bytes);
    else if (f.no === 3 && f.bytes) issuer = utf8(f.bytes);
    else if (f.no === 4) algorithm = f.value;
    else if (f.no === 5) digits = f.value;
    else if (f.no === 6) type = f.value;
  }
  const who = split(label, issuer);
  if (type === HOTP) return { ...who, reason: 'hotp' };
  const alg = ALGORITHMS[algorithm], length = DIGITS[digits];
  if (secret.length === 0 || !alg || !length || type > 2) return { ...who, reason: 'unsupported' };
  return { ...who, totp: totpUri({ secret, algorithm: alg, digits: length, period: 30, label, issuer: who.issuer }) };
}

function readExport(uri: string): OtpExportPart {
  const data = /[?&]data=([^&#]*)/.exec(uri)?.[1];
  if (!data) throw new OtpImportError(BROKEN);
  let b64: string;
  try { b64 = decodeURIComponent(data); } catch { throw new OtpImportError(BROKEN); }
  const part: OtpExportPart = { id: 0, index: 0, count: 1, accounts: [], skipped: [] };
  for (const f of fields(fromBase64(b64))) {
    if (f.no === 1 && f.bytes) {
      const a = readAccount(f.bytes);
      if ('reason' in a) part.skipped.push(a); else part.accounts.push(a);
    } else if (f.no === 3) part.count = Math.max(1, f.value);
    else if (f.no === 4) part.index = f.value;
    else if (f.no === 5) part.id = f.value;
  }
  if (part.count > MAX_PARTS || part.index >= part.count) throw new OtpImportError(BROKEN);
  if (part.accounts.length + part.skipped.length === 0) throw new OtpImportError('В этом QR-коде нет аккаунтов.');
  return part;
}

/** Добавить отсканированную часть. Повторное сканирование ничего не меняет, часть другого экспорта — ошибка. */
export function addExportPart(have: readonly OtpExportPart[], next: OtpExportPart): OtpExportPart[] {
  const first = have[0];
  if (first && (first.id !== next.id || first.count !== next.count)) throw new OtpImportError('Этот QR-код из другого экспорта. Закончите начатый или начните заново.');
  return have.some((p) => p.index === next.index) ? [...have] : [...have, next].sort((a, b) => a.index - b.index);
}

/** Номера QR-кодов (с единицы), которые ещё не отсканированы. */
export const missingParts = (have: readonly OtpExportPart[]): number[] =>
  Array.from({ length: have[0]?.count ?? 0 }, (_, i) => i).filter((i) => !have.some((p) => p.index === i)).map((i) => i + 1);

// ── Перенос в записи ───────────────────────────────────────────────────────────────────────────────────────────────

export interface OtpPlanItem {
  account: OtpAccount;
  /** id записи, где такой ключ уже есть, или "", если он повторяется в самом экспорте: переносить нечего. */
  duplicateOf: string | null;
  /** Запись, в которую предлагаем добавить код; null — предлагаем новую. Решает человек. */
  suggestedEntryId: string | null;
}

/** Одинаковые ключи с разной подписью — один и тот же код. */
function codeKey(totp: string): string | null {
  const p = parseTotp(totp);
  return p.ok ? totpUri({ ...p.params, label: '', issuer: '' }) : null;
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Издатель — это название записи или часть имени сайта: «GitHub» — github.com. */
function sameService(e: VaultEntry, issuer: string): boolean {
  const name = plain(issuer);
  return name !== '' && (plain(e.title) === name || siteHost(e.url).split('.').slice(0, -1).some((part) => plain(part) === name));
}

/**
 * Запись предлагаем, только если она одна такая: тот же сервис и тот же логин, либо тот же сервис без логина с одной из сторон.
 * Запись, где уже есть другой код, не предлагаем: перенос не заменяет ключи.
 */
export function planOtpImport(entries: readonly VaultEntry[], accounts: readonly OtpAccount[]): OtpPlanItem[] {
  const known = new Map<string, string>();
  for (const e of entries) { const k = codeKey(e.totp); if (k && !known.has(k)) known.set(k, e.id); }
  const taken = new Set<string>();
  const seen = new Set<string>();
  return accounts.map((account) => {
    const key = codeKey(account.totp) ?? '';
    const duplicateOf = known.get(key) ?? (seen.has(key) ? '' : null);
    seen.add(key);
    if (duplicateOf !== null) return { account, duplicateOf, suggestedEntryId: null };
    const login = account.name.toLowerCase();
    const service = entries.filter((e) => e.totp === '' && !taken.has(e.id) && sameService(e, account.issuer));
    const exact = service.filter((e) => login !== '' && e.username.trim().toLowerCase() === login);
    const open = service.filter((e) => login === '' || e.username.trim() === '');
    const best = exact.length > 0 ? exact : open;
    const suggestedEntryId = best.length === 1 ? best[0]!.id : null;
    if (suggestedEntryId) taken.add(suggestedEntryId);
    return { account, duplicateOf, suggestedEntryId };
  });
}

/** entryId null — создать новую запись. */
export interface OtpChoice { account: OtpAccount; entryId: string | null }
export interface OtpImportResult { attached: number; created: number; /** Запись удалили или в ней уже есть код. */ notApplied: OtpAccount[] }

/** Записать выбранное. Существующий код никогда не заменяется: между планом и нажатием хранилище могла изменить синхронизация. */
export function applyOtpImport(vault: Pick<Vault, 'add' | 'find' | 'update' | 'entryState'>, choices: readonly OtpChoice[]): OtpImportResult {
  const result: OtpImportResult = { attached: 0, created: 0, notApplied: [] };
  for (const { account, entryId } of choices) {
    if (entryId === null) {
      vault.add({ title: account.issuer || account.name || 'Код 2FA', username: account.name, totp: account.totp });
      result.created++;
      continue;
    }
    const e = vault.entryState(entryId) === 'live' ? vault.find(entryId) : undefined;
    if (!e || e.totp !== '') { result.notApplied.push(account); continue; }
    vault.update({ ...e, totp: account.totp });
    result.attached++;
  }
  return result;
}

/**
 * Код самого Google-аккаунта: хранилище лежит в Google Drive, и без другого способа входа оно запрёт само себя.
 * Издателя «Google» ставит сам Google.
 */
export const isGoogleAccount = (a: OtpAccount): boolean => a.issuer.trim().toLowerCase() === 'google';
