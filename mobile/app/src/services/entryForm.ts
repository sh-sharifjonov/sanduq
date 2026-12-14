// Модель формы редактора записи: чистые функции без UI. Тегов нет (ADR 0008, решение 9): поле `tags` записи v1
// форма не трогает — при правке запись собирается как { ...existing, ...draft }.
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { normalizeTotpInput } from '../../../../packages/core/src/totp';

export interface EntryForm {
  title: string;
  folderId: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  /** Секрет или otpauth-URI как ввёл пользователь (поле скрыто, как пароль). */
  totp: string;
  /** Значение totp при открытии формы: нетронутое (даже нераспознанное) сохраняется как есть. */
  totpOrig: string;
}

export const emptyForm = (folderId = ''): EntryForm =>
  ({ title: '', folderId, username: '', password: '', url: '', notes: '', totp: '', totpOrig: '' });

export const formFromEntry = (e: VaultEntry): EntryForm => ({
  title: e.title, folderId: e.folderId, username: e.username, password: e.password, url: e.url, notes: e.notes,
  totp: e.totp, totpOrig: e.totp,
});

export const isDirty = (a: EntryForm, b: EntryForm): boolean =>
  a.title !== b.title || a.folderId !== b.folderId || a.username !== b.username || a.password !== b.password
  || a.url !== b.url || a.notes !== b.notes || a.totp !== b.totp;

/** Текст ошибки поля TOTP (из ядра) или null. Нетронутое значение не проверяется. Секрет в тексте не повторяется. */
export function totpError(f: EntryForm): string | null {
  if (f.totp === f.totpOrig) return null;
  try { normalizeTotpInput(f.totp); return null; } catch (e) { return e instanceof Error ? e.message : 'TOTP не распознан'; }
}

export const canSave = (f: EntryForm): boolean => f.title.trim().length > 0 && totpError(f) === null;

/** Только при `canSave(f)`: totp нормализуется (секрет → otpauth-URI), нетронутое остаётся как есть. */
export const toDraft = (f: EntryForm) => ({
  title: f.title.trim(), folderId: f.folderId, username: f.username, password: f.password,
  url: f.url.trim(), notes: f.notes,
  totp: f.totp === f.totpOrig ? f.totp : normalizeTotpInput(f.totp),
});
