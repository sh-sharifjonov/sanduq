// Google sign-in for the web vault without Google's JS (ADR 0007, amendment 2026-12-10):
// our own popup to the OAuth 2.0 implicit endpoint, result relayed by /oauth/callback over BroadcastChannel.
// Token lives only in this object (tab memory). No silent renewal: a new token needs a user click.
// Never log the token or put it in error messages.
import { RemoteStorageError } from 'sanduq-sync/src/syncTypes';
import { DRIVE_FILE_SCOPE, type TokenProvider } from 'sanduq-sync/src/GoogleDriveRemote';

export const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKENINFO_ENDPOINT = 'https://oauth2.googleapis.com/tokeninfo';
export const CALLBACK_PATH = '/oauth/callback';
/** Callback page → vault tab. Same-origin only by definition of BroadcastChannel. */
export const OAUTH_CHANNEL = 'sanduq-oauth';
/** Treat the token as expired this long before Google does, so a request never starts with a dying token. */
const EXPIRY_SKEW_MS = 60_000;
// shortcut: a popup closed by the user is not detected (popup.closed is unreliable once Google's COOP page
// severs the opener — live test); the attempt ends on cancel(), a new signIn() or this timeout.
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

export type GoogleAuthReason =
  /** window.open returned null (popup blocker). UI.md §5.3 / §5.7. */
  | 'popup-blocked'
  /** cancel(), a newer signIn(), or no answer within the timeout. */
  | 'cancelled'
  /** User refused on Google's consent screen (`error=access_denied`). */
  | 'access-denied'
  /** Token granted without drive.file (user unticked it on the granular consent screen). */
  | 'scope-denied'
  /** Google error other than access_denied, or a token that is not ours (wrong `aud`, rejected by tokeninfo). */
  | 'invalid-token'
  /** No Google client configured (Electron: no sanduq.oauth.json, or Google rejected the client). */
  | 'not-configured'
  /** tokeninfo unreachable. */
  | 'network'
  /** No token or it expired: the UI must show «Переподключить Google» and call signIn() from a click. */
  | 'needs-user-gesture';

/** Typed sign-in state for the UI; also a RemoteStorageError so SyncEngine maps it (unauthorized → authRequired). */
export class GoogleAuthError extends RemoteStorageError {
  constructor(readonly reason: GoogleAuthReason, message: string) {
    super(reason === 'network' ? 'transient' : 'unauthorized', message);
    this.name = 'GoogleAuthError';
  }
}

export type GooglePrompt = 'consent' | 'select_account';

interface Pending { state: string; resolve: () => void; reject: (e: Error) => void }

export class GoogleAuth implements TokenProvider {
  /** Account e-mail for `login_hint` once the caller knows it (settings). */
  loginHint: string | undefined;
  private token: string | null = null;
  private expiresAt = 0;
  private pending: Pending | null = null;
  /** After forget()/signOut() the next sign-in asks which account, so «Выйти» never silently signs back into the same one. */
  private pickAccount = false;

  constructor(private readonly clientId: string, private readonly redirectUri: string) {}

  /** Switch account (browser lock screen): drop the in-memory token and hint; the next signIn() asks which account. No revoke —
   *  the grant stays for that account, so coming back to it needs no new consent. */
  forget(): void {
    this.cancel();
    this.token = null;
    this.expiresAt = 0;
    this.loginHint = undefined;
    this.pickAccount = true;
  }

  /** «Выйти из Google» (Settings, main screen): the token lives only in memory, so forgetting it is the sign-out. */
  signOut(): Promise<void> {
    this.forget();
    return Promise.resolve();
  }

  /** True while a non-expired token is held: the unlock click opens the popup only when this is false (UI.md §5.4). */
  hasToken(): boolean {
    return this.token !== null && Date.now() < this.expiresAt;
  }

  /**
   * Opens Google's popup. Call it synchronously from a click handler: the popup is opened before the first await,
   * otherwise the browser blocks it. `prompt` only when needed: `select_account` to switch accounts,
   * `consent` after `scope-denied`. Rejects with GoogleAuthError.
   */
  signIn(prompt?: GooglePrompt): Promise<void> {
    this.cancel();
    const state = randomState();
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'token',
      scope: DRIVE_FILE_SCOPE,
      state,
    });
    if (this.loginHint) params.set('login_hint', this.loginHint);
    const ask = prompt ?? (this.pickAccount ? 'select_account' : undefined);
    if (ask) params.set('prompt', ask);

    const popup = window.open(`${AUTH_ENDPOINT}?${params}`, 'sanduq-google', 'popup,width=500,height=650');
    if (!popup) return Promise.reject(new GoogleAuthError('popup-blocked', 'The browser blocked the Google sign-in window.'));
    popup.focus?.(); // a window left from an earlier attempt is reused by name and may sit behind the browser

    const channel = new BroadcastChannel(OAUTH_CHANNEL);
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.cancel(), SIGN_IN_TIMEOUT_MS);
      const done = () => { clearTimeout(timer); channel.close(); if (this.pending === pending) this.pending = null; };
      const pending: Pending = {
        state,
        resolve: () => { done(); resolve(); },
        reject: (e) => { done(); reject(e); },
      };
      this.pending = pending;
      channel.onmessage = (ev: MessageEvent) => {
        const data = ev.data as Record<string, unknown> | null;
        // Another tab's sign-in or a stale/forged callback: not ours, never used.
        if (typeof data !== 'object' || data === null || data.state !== state || this.pending !== pending) return;
        validateCallback(data, this.clientId).then((t) => {
          if (this.pending !== pending) return; // cancelled while tokeninfo was in flight
          this.token = t.token;
          this.expiresAt = t.expiresAt;
          this.pickAccount = false;
          pending.resolve();
        }, pending.reject);
      };
    });
  }

  /** Ends a waiting sign-in («Отмена»). The token, if any, stays. */
  cancel(): void {
    this.pending?.reject(new GoogleAuthError('cancelled', 'Google sign-in was cancelled.'));
  }

  async getAccessToken(): Promise<string> {
    if (this.token !== null && this.hasToken()) return this.token;
    this.token = null;
    throw new GoogleAuthError('needs-user-gesture', 'Google session expired; sign in again.');
  }

  /** After a 401: a token obtained since `stale` (the user re-signed in) is returned; otherwise a click is needed. */
  async refreshAccessToken(stale: string): Promise<string> {
    if (this.token === stale) this.token = null;
    return this.getAccessToken();
  }
}

/** Checks the callback result: Google error, `aud` and granted scope via tokeninfo, lifetime. */
export async function validateCallback(data: Record<string, unknown>, clientId: string): Promise<{ token: string; expiresAt: number }> {
  if (data.error === 'access_denied') throw new GoogleAuthError('access-denied', 'Google access was denied.');
  const token = data.access_token;
  if (typeof data.error === 'string' || typeof token !== 'string' || token === '')
    throw new GoogleAuthError('invalid-token', 'Google returned no access token.');

  let res: Response;
  try {
    res = await fetch(`${TOKENINFO_ENDPOINT}?access_token=${encodeURIComponent(token)}`, { method: 'GET' });
  } catch {
    throw new GoogleAuthError('network', 'Google is unreachable.');
  }
  if (res.status >= 500) throw new GoogleAuthError('network', `Token check failed (HTTP ${res.status}).`);
  const info = (res.ok ? await res.json().catch(() => null) : null) as
    { aud?: unknown; scope?: unknown; expires_in?: unknown } | null;
  // aud: a token issued to another client (token substitution) must not be used.
  if (!info || info.aud !== clientId) throw new GoogleAuthError('invalid-token', 'The access token was not issued to Sanduq.');
  const scopes = typeof info.scope === 'string' ? info.scope.split(' ') : [];
  if (!scopes.includes(DRIVE_FILE_SCOPE)) throw new GoogleAuthError('scope-denied', 'Google Drive access was not granted.');
  const seconds = Number(info.expires_in);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new GoogleAuthError('invalid-token', 'The access token has expired.');

  return { token, expiresAt: Date.now() + seconds * 1000 - EXPIRY_SKEW_MS };
}

/** 256-bit CSRF `state` from the CSPRNG. */
export function randomState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** null when VITE_GOOGLE_CLIENT_ID is not set (web/.env.example): the UI shows sign-in as unavailable. */
export function createGoogleAuth(): GoogleAuth | null {
  const clientId: unknown = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return typeof clientId === 'string' && clientId !== '' ? new GoogleAuth(clientId, location.origin + CALLBACK_PATH) : null;
}
