// Резервные коды 2FA (ADR 0012): разбор вставленного списка. Чистые функции; коды — секрет, не логировать.
import type { BackupCode } from './sanduq';

const word = (t: string) => /^[a-zа-яё]+$/i.test(t);

/**
 * Текст → коды, без повторов. Понимает файл Google («1. 1234 5678»), списки GitHub, Discord и подобные: по одному в строке или
 * через табуляцию, запятую, пробел; номера, маркеры и строки с обычными словами отбрасываются.
 * Разбор готового списка (по коду в строке) его не меняет.
 */
export function parseBackupCodes(text: string): string[] {
  const codes = new Set<string>();
  for (const line of text.replace(/\u00a0/g, ' ').split(/[\r\n]+/)) {
    const words = line.split(/\s+/).map(t => t.replace(/^[^a-zа-яё\d]+|[^a-zа-яё\d]+$/gi, '')).filter(word);
    if (new Set(words.map(w => w.length)).size > 1) continue; // «SAVE YOUR BACKUP CODES»: у кодов длина одинаковая
    for (const part of line.replace(/(^|\s)\d{1,2}[.)]\s+/g, '\n').split(/[\n\t,;|]| {2,}/)) {
      const tokens = part.split(/\s+/).filter(t => /[a-z\d]/i.test(t) && !t.includes('@'));
      // Части одной длины до 5 символов: цифры — коды парами («1234 5678»), с буквами — один длинный код («ABCD EFGH JKLM»).
      const groups = tokens.length > 0 && tokens.every(t => t.length <= 5 && t.length === tokens[0]!.length);
      const size = !groups ? 1 : /[a-z]/i.test(part) ? tokens.length : tokens.length % 2 === 0 ? 2 : 1;
      for (let i = 0; i < tokens.length; i += size) codes.add(tokens.slice(i, i + size).join(' '));
    }
  }
  return [...codes];
}

/** Поле редактора: по коду в строке. */
export const backupCodesText = (codes: readonly BackupCode[]): string => codes.map(c => c.code).join('\n');

/** Правка списка текстом: у кодов, которые остались, сохраняется отметка «использован». Нетронутый текст — тот же список. */
export function editBackupCodes(text: string, old: readonly BackupCode[] = []): BackupCode[] {
  if (text === backupCodesText(old)) return [...old];
  const used = new Set(old.filter(c => c.used).map(c => c.code));
  return parseBackupCodes(text).map(code => ({ code, used: used.has(code) }));
}

/** Список с переключённой отметкой «использован» у одного кода. */
export const toggleBackupCode = (codes: readonly BackupCode[], code: string): BackupCode[] =>
  codes.map(c => (c.code === code ? { code, used: !c.used } : c));
