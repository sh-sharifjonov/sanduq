// Вход в Google для Desktop-клиента (Electron, ADR 0007, поправка 2026-12-10): системный браузер +
// loopback `http://127.0.0.1:{port}` + PKCE S256. Платформонезависимо: только fetch и глобальный WebCrypto.
// Источник: https://developers.google.com/identity/protocols/oauth2/native-app (прочитано 2026-12-10).
//
// Контракт loopback-сервера (реализация — в `electron/` main-процесса, не здесь):
//  1. Node `http`, слушает ТОЛЬКО `127.0.0.1`, порт 0 (случайный свободный) → `redirectUri(port)`.
//  2. Одноразовый: после первого запроса, который `parseRedirect` вернул не `null` (успех или ошибка), отвечает
//     страницей «можно закрыть вкладку» (без внешних ресурсов) и закрывает сервер. Запросы, для которых
//     `parseRedirect` вернул `null` (например `/favicon.ico`), отвечают 404 и сервер не закрывают.
//  3. Тайм-аут (рекомендуется 5 мин) и отмена пользователем в UI → закрыть сервер, `GoogleAuthError('cancelled')`.
//  4. Только GET; чужой Host (не `127.0.0.1:{port}`) — 400. URL запроса (с `code`) не логировать.
//  5. Порядок: createPkce + createState → listen → buildAuthUrl → shell.openExternal → ждать запрос →
//     parseRedirect(req.url, state) → exchangeCode → InstalledTokenProvider.adopt (refresh-токен в
//     RefreshTokenStore на safeStorage); в renderer по IPC — только access token.
// Токены, коды, verifier и client_secret в сообщения ошибок и логи не попадают.
import { DRIVE_APPDATA_SCOPE, REQUEST_TIMEOUT_MS, type FetchLike, type TokenProvider } from './GoogleDriveRemote';
import { RemoteStorageError, isAbortError } from './syncTypes';

export const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
/** Не отдавать access token, который истекает раньше, чем через столько мс. */
export const EXPIRY_MARGIN_MS = 60_000;

/** Desktop-клиент: по модели Google не секрет, но в репозиторий не коммитится (GOOGLE_SETUP.md §4a). */
export interface InstalledClientConfig { clientId: string; clientSecret: string }

export type GoogleAuthErrorKind =
  /** `invalid_grant`: refresh-токен отозван/просрочен — нужен повторный вход пользователя. */
  | 'reauth_required'
  /** Пользователь отказал в доступе (`access_denied`). */
  | 'access_denied'
  /** Гранулярное согласие: галочку Drive сняли. */
  | 'scope_denied'
  /** `state` не совпал — запрос не от нашего потока. */
  | 'state_mismatch'
  /** `invalid_client` и т.п.: неверный client_id/secret в конфигурации сборки. */
  | 'misconfigured'
  /** Нет сети, 5xx, 429, таймаут — повторить позже. */
  | 'transient'
  /** Ответ Google не соответствует ожиданиям. */
  | 'protocol'
  /** Вход прерван (тайм-аут loopback, отмена) — выставляет вызывающий. */
  | 'cancelled';

export class GoogleAuthError extends Error {
  constructor(readonly kind: GoogleAuthErrorKind, message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'GoogleAuthError';
  }
}

export interface Pkce { verifier: string; challenge: string }
export interface TokenSet {
  accessToken: string;
  /** Выдан при обмене кода; при refresh — только если Google прислал новый. */
  refreshToken?: string;
  /** Unix-мс. */
  expiresAt: number;
}

/** Абстракция хранения refresh-токена (реализация на `safeStorage` — в `electron/`). */
export interface RefreshTokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

interface CryptoLike {
  getRandomValues(a: Uint8Array): Uint8Array;
  subtle: { digest(alg: string, data: Uint8Array): Promise<ArrayBuffer> };
}
const webCrypto = (): CryptoLike => {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!c?.subtle) throw new GoogleAuthError('protocol', 'WebCrypto is not available.');
  return c;
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

const randomToken = (bytes: number): string => base64url(webCrypto().getRandomValues(new Uint8Array(bytes)));

/** RFC 7636: verifier — 32 случайных байта → 43 символа base64url; challenge = base64url(SHA-256(verifier)). */
export async function createPkce(): Promise<Pkce> {
  const verifier = randomToken(32);
  const ascii = Uint8Array.from(verifier, (ch) => ch.charCodeAt(0));
  const challenge = base64url(new Uint8Array(await webCrypto().subtle.digest('SHA-256', ascii)));
  return { verifier, challenge };
}

/** `state` — 256 бит CSPRNG (43 символа base64url). */
export const createState = (): string => randomToken(32);

export const redirectUri = (port: number): string => `http://127.0.0.1:${port}`;

/**
 * URL входа. `prompt=consent`: вход начинается только когда refresh-токена нет, а Google отдаёт refresh-токен
 * надёжно лишь при показе согласия (при повторной выдаче без `consent` он может не прийти — пришлось бы просить
 * вход ещё раз). Выбор аккаунта Google показывает сам. `access_type=offline` нужен для refresh-токена.
 */
export function buildAuthUrl(o: {
  clientId: string; port: number; challenge: string; state: string; loginHint?: string;
}): string {
  if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) throw new GoogleAuthError('protocol', 'Invalid loopback port.');
  const p = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: redirectUri(o.port),
    response_type: 'code',
    scope: DRIVE_APPDATA_SCOPE,
    code_challenge: o.challenge,
    code_challenge_method: 'S256',
    state: o.state,
    access_type: 'offline',
    prompt: 'consent',
  });
  if (o.loginHint) p.set('login_hint', o.loginHint);
  return `${AUTH_ENDPOINT}?${p}`;
}

/** Сравнение за время, не зависящее от позиции первого различия. */
export function safeEqual(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

/**
 * Разбор запроса на loopback (`req.url`, например `/?code=…&state=…`). Возвращает `code`;
 * `null` — это не redirect Google (другой путь или нет параметров), сервер продолжает ждать.
 * Бросает `state_mismatch`, `access_denied` (`error=access_denied`), `protocol` (прочее).
 */
export function parseRedirect(requestUrl: string, expectedState: string): string | null {
  let u: URL;
  try { u = new URL(requestUrl, 'http://127.0.0.1'); } catch { return null; }
  if (u.pathname !== '/' || (!u.searchParams.has('code') && !u.searchParams.has('error'))) return null;
  // state проверяем первым: ответу с чужим state не доверяем, в том числе его `error`.
  if (!safeEqual(u.searchParams.get('state') ?? '', expectedState)) throw new GoogleAuthError('state_mismatch', 'OAuth state mismatch.');
  const err = u.searchParams.get('error');
  if (err !== null) {
    throw new GoogleAuthError(err === 'access_denied' ? 'access_denied' : 'protocol', `Google sign-in failed (${err.slice(0, 40)}).`);
  }
  const code = u.searchParams.get('code');
  if (!code) throw new GoogleAuthError('protocol', 'Redirect has no code.');
  return code;
}

interface Deps { fetchFn?: FetchLike; now?: () => number; timeoutMs?: number }

/** code → токены. Требует refresh-токен и `drive.appdata` в выданном scope. */
export async function exchangeCode(
  cfg: InstalledClientConfig, o: { code: string; verifier: string; port: number }, d: Deps = {},
): Promise<TokenSet & { refreshToken: string }> {
  const t = await tokenRequest(cfg, {
    grant_type: 'authorization_code', code: o.code, code_verifier: o.verifier, redirect_uri: redirectUri(o.port),
  }, d, true);
  if (!t.refreshToken) throw new GoogleAuthError('protocol', 'Google returned no refresh token.');
  return { ...t, refreshToken: t.refreshToken };
}

/** Новый access token по refresh-токену. `invalid_grant` → `GoogleAuthError('reauth_required')`. */
export const refreshTokens = (cfg: InstalledClientConfig, refreshToken: string, d: Deps = {}): Promise<TokenSet> =>
  tokenRequest(cfg, { grant_type: 'refresh_token', refresh_token: refreshToken }, d, false);

async function tokenRequest(
  cfg: InstalledClientConfig, params: Record<string, string>, d: Deps, scopeRequired: boolean,
): Promise<TokenSet> {
  if (!cfg.clientId || !cfg.clientSecret) throw new GoogleAuthError('misconfigured', 'Google client is not configured.');
  const fetchFn = d.fetchFn ?? ((url, init) => fetch(url, init));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), d.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchFn(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params }).toString(),
      signal: ctl.signal,
    });
  } catch (e) {
    throw new GoogleAuthError('transient', isAbortError(e) ? 'Token request timed out.' : 'Google is unreachable.', e);
  } finally { clearTimeout(timer); }

  let body: { error?: string; access_token?: string; refresh_token?: string; expires_in?: number; scope?: string } = {};
  try { body = (await res.json()) as typeof body; } catch { /* не JSON */ }
  if (!res.ok) {
    if (body.error === 'invalid_grant') throw new GoogleAuthError('reauth_required', 'Google sign-in required again (invalid_grant).');
    if (body.error === 'invalid_client' || body.error === 'unauthorized_client')
      throw new GoogleAuthError('misconfigured', 'Google rejected the client configuration.');
    const transient = res.status === 429 || res.status >= 500 || res.status === 408;
    throw new GoogleAuthError(transient ? 'transient' : 'protocol', `Token request failed (HTTP ${res.status}).`);
  }
  if (typeof body.access_token !== 'string' || !body.access_token || typeof body.expires_in !== 'number')
    throw new GoogleAuthError('protocol', 'Token response is incomplete.');
  // Гранулярное согласие: пользователь мог снять галочку Drive. При refresh scope может отсутствовать — тогда не проверяем.
  if ((body.scope !== undefined || scopeRequired) && !(body.scope ?? '').split(' ').includes(DRIVE_APPDATA_SCOPE))
    throw new GoogleAuthError('scope_denied', 'Google Drive access was not granted.');
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' && body.refresh_token ? body.refresh_token : undefined,
    expiresAt: (d.now ?? Date.now)() + body.expires_in * 1000,
  };
}

/** TokenProvider для GoogleDriveRemote: access token в памяти, refresh-токен — в RefreshTokenStore. */
export class InstalledTokenProvider implements TokenProvider {
  private cached: TokenSet | null = null;
  constructor(
    private readonly cfg: InstalledClientConfig,
    private readonly store: RefreshTokenStore,
    private readonly deps: Deps = {},
  ) {}

  /** После успешного exchangeCode: сохранить refresh-токен и токен в памяти. */
  async adopt(t: TokenSet & { refreshToken: string }): Promise<void> {
    await this.store.set(t.refreshToken);
    this.cached = t;
  }

  async getAccessToken(): Promise<string> {
    const now = (this.deps.now ?? Date.now)();
    if (this.cached && this.cached.expiresAt - EXPIRY_MARGIN_MS > now) return this.cached.accessToken;
    return this.renew();
  }

  async refreshAccessToken(_stale: string): Promise<string> {
    this.cached = null;
    return this.renew();
  }

  private async renew(): Promise<string> {
    const rt = await this.store.get();
    if (!rt) throw new RemoteStorageError('unauthorized', 'Google sign-in required.');
    try {
      const t = await refreshTokens(this.cfg, rt, this.deps);
      if (t.refreshToken) await this.store.set(t.refreshToken);
      this.cached = t;
      return t.accessToken;
    } catch (e) {
      this.cached = null;
      if (e instanceof GoogleAuthError && e.kind === 'reauth_required') {
        await this.store.clear();
        throw new RemoteStorageError('unauthorized', 'Google sign-in required again.', e);
      }
      if (e instanceof GoogleAuthError && e.kind === 'transient') throw new RemoteStorageError('transient', e.message, e);
      throw new RemoteStorageError('unauthorized', 'Google sign-in failed.', e);
    }
  }
}
