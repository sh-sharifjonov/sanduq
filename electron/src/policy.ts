import { resolve, sep } from 'node:path';

export const APP_SCHEME = 'app';
export const APP_HOST = 'sanduq';

function parse(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

export function isAppUrl(rawUrl: string): boolean {
  const url = parse(rawUrl);
  return url !== null && url.protocol === `${APP_SCHEME}:` && url.hostname === APP_HOST;
}

/** Maps an app:// URL to a file inside `root`, or null if it is foreign, malformed or escapes `root`. */
export function resolveAppPath(root: string, rawUrl: string): string | null {
  const url = parse(rawUrl);
  if (url === null || !isAppUrl(rawUrl)) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (path.includes('\0') || path.includes('\\') || path.includes('..')) return null;
  if (path.endsWith('/')) path += 'index.html';
  const base = resolve(root);
  const file = resolve(base, `.${path}`);
  // shortcut: lexical check only (no realpath); dist is build output without symlinks, revisit if user-writable content is ever served.
  return file.startsWith(base + sep) ? file : null;
}

/** Only http(s) may leave the app via shell.openExternal (no file:, javascript:, custom OS handlers). */
export function isSafeExternalUrl(rawUrl: string): boolean {
  const url = parse(rawUrl);
  return url !== null && (url.protocol === 'https:' || url.protocol === 'http:');
}

/**
 * Response headers for app:// taken from web/public/_headers (the "/*" block), the single source of the CSP.
 * HSTS is dropped: it means nothing for a custom scheme.
 */
export function parseHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (!raw.startsWith(' ') && !raw.startsWith('\t')) {
      inBlock = line === '/*';
      continue;
    }
    if (!inBlock) continue;
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).trim();
    if (name.toLowerCase() === 'strict-transport-security') continue;
    headers[name] = line.slice(colon + 1).trim();
  }
  return headers;
}
