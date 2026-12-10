// Pure part of Google sign-in (no electron import, unit-testable): config file and the one-shot loopback server.
// Contract: header of packages/sync/src/GoogleInstalledAuth.ts. Never log request URLs (they carry `code`).
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { GoogleAuthError, parseRedirect, type InstalledClientConfig } from 'sanduq-sync/src/GoogleInstalledAuth';

export const CONFIG_FILE = 'sanduq.oauth.json';
export const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
export const CHANNELS = { signIn: 'sanduq:auth:sign-in', token: 'sanduq:auth:token', signOut: 'sanduq:auth:sign-out' } as const;

const DONE_PAGE =
  '<!doctype html><meta charset="utf-8"><title>Sanduq</title><body style="font-family:system-ui;margin:3rem">' +
  '<h1>Sanduq</h1><p>Sign-in finished. You can close this tab and return to the app.</p></body>';

/** Same file the C# desktop reads: the JSON downloaded from Cloud Console, `{"installed": {client_id, client_secret}}`. */
export function parseOAuthConfig(text: string): InstalledClientConfig | null {
  try {
    const i = (JSON.parse(text) as { installed?: { client_id?: unknown; client_secret?: unknown } }).installed;
    if (typeof i?.client_id !== 'string' || i.client_id.trim() === '' || i.client_id.startsWith('…')) return null;
    return { clientId: i.client_id, clientSecret: typeof i.client_secret === 'string' ? i.client_secret : '' };
  } catch {
    return null;
  }
}

export async function loadConfig(dirs: string[]): Promise<InstalledClientConfig | null> {
  for (const d of dirs) {
    try {
      const c = parseOAuthConfig(await readFile(join(d, CONFIG_FILE), 'utf8'));
      if (c) return c;
    } catch { /* next candidate */ }
  }
  return null;
}

/** What the loopback server does with a request: answer + stop (code/error), 404 + keep waiting (ignore), or reject. */
export type LoopbackVerdict =
  | { kind: 'code'; code: string }
  | { kind: 'error'; error: GoogleAuthError }
  | { kind: 'ignore' }
  | { kind: 'reject'; status: 400 | 405 };

export function judgeLoopbackRequest(
  method: string | undefined, host: string | undefined, url: string | undefined, port: number, state: string,
): LoopbackVerdict {
  if (host !== `127.0.0.1:${port}`) return { kind: 'reject', status: 400 };
  if (method !== 'GET') return { kind: 'reject', status: 405 };
  try {
    const code = parseRedirect(url ?? '', state);
    return code === null ? { kind: 'ignore' } : { kind: 'code', code };
  } catch (e) {
    return e instanceof GoogleAuthError ? { kind: 'error', error: e } : { kind: 'ignore' };
  }
}

const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  'Referrer-Policy': 'no-referrer',
};

/** Waits for Google's redirect and resolves the auth code. One shot, 127.0.0.1 only; `start` gets the port and opens the browser. */
export function waitForRedirect(
  state: string, start: (port: number) => void, timeoutMs = SIGN_IN_TIMEOUT_MS, signal?: AbortSignal,
): Promise<{ code: string; port: number }> {
  return new Promise((resolve, reject) => {
    const finish = (fn: () => void) => { clearTimeout(timer); server.close(); server.closeAllConnections(); fn(); };
    const timer = setTimeout(() => finish(() => reject(new GoogleAuthError('cancelled', 'Google sign-in timed out.'))), timeoutMs);
    signal?.addEventListener('abort', () => finish(() => reject(new GoogleAuthError('cancelled', 'Google sign-in was cancelled.'))), { once: true });
    const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const port = (server.address() as AddressInfo).port;
      const v = judgeLoopbackRequest(req.method, req.headers.host, req.url, port, state);
      if (v.kind === 'reject') { res.writeHead(v.status).end(); return; }
      if (v.kind === 'ignore') { res.writeHead(404).end(); return; }
      res.writeHead(200, PAGE_HEADERS).end(DONE_PAGE);
      finish(() => (v.kind === 'code' ? resolve({ code: v.code, port }) : reject(v.error)));
    });
    server.on('error', () => finish(() => reject(new GoogleAuthError('protocol', 'Could not start the sign-in listener.'))));
    server.listen(0, '127.0.0.1', () => {
      try { start((server.address() as AddressInfo).port); } catch (e) { finish(() => reject(e)); }
    });
  });
}
