// Чистые функции карточки записи: адрес сайта и подпись «Изменено».

/** Адрес для «Открыть сайт»: только http/https; «голый» хост → https://. Иначе null (javascript:, file: и т.п. не открываем). */
export function webUrl(raw: string): string | null {
  const u = raw.trim();
  if (!u || /\s/.test(u)) return null;
  if (/^https?:\/\/[^/?#\s]+/i.test(u)) return u;
  if (/^https?:/i.test(u)) return null;
  if (u.startsWith('//')) return null;
  const hostPort = /^[^/?#:\s]+:\d+(?:[/?#]|$)/.test(u);
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !hostPort) return null;   // другая схема (host:port — не схема)
  return /^[^/?#\s]+\.[^/?#\s]+/.test(u) || /^localhost(?:[:/?#]|$)/i.test(u) ? `https://${u}` : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «Изменено 26.11.2026 14:05». updatedAt — число (мс). Устройство в записи не хранится — не выводим. */
export function modifiedLabel(updatedAt: number): string {
  const d = new Date(updatedAt);
  if (!Number.isFinite(updatedAt) || Number.isNaN(d.getTime())) return '';
  return `Изменено ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
