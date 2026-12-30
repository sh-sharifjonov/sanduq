// Загрузка иконок сайтов из сервиса favicon Google (ADR 0010). Наружу уходит только имя сайта.
// Веб загрузить не может (нет CORS) — только Electron (main-процесс) и mobile.
import { MAX_ICON_BYTES, siteHost, type Vault } from '../../core/src/sanduq';
import type { FetchLike } from './GoogleDriveRemote';

export const ICON_ENDPOINT = 'https://t0.gstatic.com/faviconV2';
/** Раз в 30 дней иконка загружается заново (и повторяется вопрос о сайте, у которого её не было). */
export const ICON_MAX_AGE_MS = 30 * 86_400_000;
const TIMEOUT_MS = 5_000;
const PARALLEL = 4;
/** Столько сбоев подряд — сети нет: остальные сайты не спрашиваем до следующего запуска. */
const MAX_FAILURES = 3;

/** null — у сайта нет иконки (или она слишком большая); сбой сети или сервиса — исключение, спросим в другой раз. */
export type IconLoader = (host: string) => Promise<Uint8Array | null>;

/** Байты недоверенные: пригодность картинки проверяет ядро (`Vault.setIcon`). */
export async function fetchSiteIcon(host: string, fetchFn: FetchLike = (url, init) => fetch(url, init)): Promise<Uint8Array | null> {
  if (host === '' || siteHost(host) !== host) throw new Error('Not a public site.');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const site = encodeURIComponent(`https://${host}`);
    const res = await fetchFn(`${ICON_ENDPOINT}?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${site}&size=64`,
      { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: abort.signal });
    if (res.status === 404) return null;   // тело — заглушка-глобус
    if (res.status !== 200) throw new Error(`Icon service: ${res.status}.`);
    const png = new Uint8Array(await res.arrayBuffer());
    return png.length <= MAX_ICON_BYTES ? png : null;
  } finally { clearTimeout(timer); }
}

const running = new WeakSet<Vault>();

/**
 * Загрузить недостающие и устаревшие иконки. `allowed` проверяется перед каждым запросом (блокировка, выключенная
 * настройка). true — хранилище изменилось: сохранить и перерисовать. Второй вызов во время первого ничего не делает.
 */
export async function refreshIcons(vault: Vault, load: IconLoader, allowed: () => boolean): Promise<boolean> {
  if (running.has(vault)) return false;
  running.add(vault);
  const asked = new Set<string>();
  const ok = () => !vault.isLocked && allowed();
  let failures = 0, changed = false;
  const worker = async (): Promise<void> => {
    while (failures < MAX_FAILURES && ok()) {
      // Список — заново на каждом шаге: за время загрузки могли появиться записи.
      const host = vault.iconHosts(ICON_MAX_AGE_MS).find((h) => !asked.has(h));
      if (host === undefined) return;
      asked.add(host);
      let png: Uint8Array | null;
      try { png = await load(host); } catch { failures++; continue; }
      failures = 0;
      if (vault.isLocked) return;
      vault.setIcon(host, png);
      changed = true;
    }
  };
  try { await Promise.all(Array.from({ length: PARALLEL }, worker)); }
  finally { running.delete(vault); }
  return changed && !vault.isLocked;
}
