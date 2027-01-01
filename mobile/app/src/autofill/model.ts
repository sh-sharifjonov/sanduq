// Что заполняем и какие записи предложить (ADR 0014). Чистые функции без React и нативного кода.
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { matchesSite } from '../../../../packages/core/src/siteMatch';
import { parseTotp, totpCode } from '../../../../packages/core/src/totp';
import { sortByTitle } from '../services/homeModel';

/** Начальные свойства окна — FillTarget.toProps() в Kotlin. */
export interface AutofillRequest {
  requestId: string;
  packageName: string;
  /** Только от браузера с проверенной подписью. */
  webDomain?: string | null;
  webScheme?: string | null;
  hasUsername: boolean;
  hasPassword: boolean;
  /** Поле одноразового кода; тогда логина и пароля в запросе нет. */
  hasCode: boolean;
}

export type FillTarget = { kind: 'site'; origin: string } | { kind: 'app'; packageName: string };

/**
 * Куда уйдёт пароль. Схема неизвестна (Android до 9) — `http`: запись `https` сама не подойдёт, спросим.
 * Адрес, который не похож на имя хоста, не показываем и не сравниваем — это приложение.
 */
export function targetOf(r: AutofillRequest): FillTarget {
  const host = r.webDomain ?? '';
  if (!/^(?:[^\s/?#@\\:[\]]+|\[[\da-f:.]+\])$/i.test(host)) return { kind: 'app', packageName: r.packageName };
  return { kind: 'site', origin: `${r.webScheme?.toLowerCase() === 'https' ? 'https' : 'http'}://${host.toLowerCase()}` };
}

export interface Choices { matching: VaultEntry[]; others: VaultEntry[] }

/** Приложению подходящих нет никогда: имя пакета выбирает его автор. */
export function choicesFor(entries: readonly VaultEntry[], target: FillTarget): Choices {
  const matching: VaultEntry[] = [];
  const others: VaultEntry[] = [];
  for (const e of sortByTitle(entries)) (target.kind === 'site' && matchesSite(e.url, target.origin) ? matching : others).push(e);
  return { matching, others };
}

/** Для поля кода — только записи с рабочим TOTP: в остальных заполнять нечего. */
export const offered = (entries: readonly VaultEntry[], r: AutofillRequest): readonly VaultEntry[] =>
  (r.hasCode ? entries.filter((e) => parseTotp(e.totp).ok) : entries);

/** Что уходит системе: только то, для чего есть поле. Код — на момент вызова. */
export const valuesFor = (e: VaultEntry, r: AutofillRequest, nowMs: number): [username: string, password: string, code: string] =>
  [r.hasUsername ? e.username : '', r.hasPassword ? e.password : '', r.hasCode ? totpCode(e.totp, nowMs)?.code ?? '' : ''];

/** Есть ли в записи хоть что-то для полей, которые просят заполнить. */
export const canFill = (e: VaultEntry, r: AutofillRequest): boolean =>
  valuesFor(e, r, Date.now()).some((v) => v !== '');

/** Вопрос перед заполнением чужого сайта или приложения. */
export function confirmText(e: VaultEntry, target: FillTarget): string {
  const saved = e.url.trim() === '' ? 'В записи нет адреса сайта.' : `Запись сохранена для ${e.url.trim()}.`;
  return target.kind === 'site'
    ? `${saved} Открыт другой адрес — ${target.origin}. Проверьте его: так выглядят и поддельные страницы.`
    : `${saved} Данные получит приложение ${target.packageName}. Sanduq не может проверить, чьё оно: имя пакета выбирает его автор.`;
}
