// Аварийный набор: разбор кода на группы и проверка «последней группы» (подтверждение, что код записан).
import { normalizeRecoveryCode } from '../../../../packages/core/src/sanduq';

export const KIT_TITLE = 'Аварийный набор';
export const KIT_LINES = [
  'Запишите код от руки на бумаге. Он показан один раз: приложение его не хранит, скопировать его нельзя.',
  'Код — второй мастер-пароль: кто нашёл бумагу и имеет доступ к вашему Google-аккаунту, откроет хранилище. Хранить отдельно от устройств и от данных Google-аккаунта.',
  'Один код без Drive бесполезен. Если забудете мастер-пароль, на экране входа нажмите «Забыли пароль?».',
];

export const codeGroups = (code: string): string[] => code.split('-');

/** Ввод последней группы: регистр, пробелы и похожие символы (O→0, I/L→1) не мешают, как и при вводе кода. */
export function lastGroupMatches(code: string, typed: string): boolean {
  const last = codeGroups(code).pop() ?? '';
  const t = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return t.length > 0 && t === normalizeRecoveryCode(code).slice(-last.length);
}
