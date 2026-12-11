// Google sign-in inside the Electron shell: the main process owns the refresh token and the loopback flow
// (electron/src/googleSignIn.ts); this page only gets short-lived access tokens over window.sanduqDesktop.auth.
// Never log tokens.
import type { TokenProvider } from 'sanduq-sync/src/GoogleDriveRemote';
import { GoogleAuthError, createGoogleAuth, type GoogleAuthReason, type GooglePrompt } from './GoogleAuth';

/** The preload surface (electron/src/preload.cts). */
export interface DesktopAuthBridge {
  signIn(): Promise<{ persistent: boolean } | void>;
  getAccessToken(staleToken?: string): Promise<string>;
  signOut(): Promise<void>;
}

/** Window event after «Выйти из Google»: an open vault's sync goes back to the reconnect state. */
export const SIGNED_OUT_EVENT = 'sanduq:signed-out';

const REASONS: readonly GoogleAuthReason[] = [
  'cancelled', 'access-denied', 'scope-denied', 'invalid-token', 'not-configured', 'network', 'needs-user-gesture',
];

/** Main throws `Error('sanduq-auth:<reason>')`; Electron wraps the text, so search for the marker. */
function toAuthError(e: unknown): GoogleAuthError {
  const m = /sanduq-auth:([a-z-]+)/.exec(e instanceof Error ? e.message : '');
  const reason = REASONS.find((r) => r === m?.[1]) ?? 'invalid-token';
  return new GoogleAuthError(reason, 'Google sign-in failed.');
}

export class DesktopAuth implements TokenProvider {
  /** false after a sign-in when safeStorage cannot protect the refresh token: the sign-in repeats on every start. */
  persistent: boolean | null = null;
  private pending: { reject(e: Error): void } | null = null;

  constructor(private readonly bridge: DesktopAuthBridge) {}

  /** `prompt` is ignored: the system-browser flow always shows the consent screen. */
  signIn(_prompt?: GooglePrompt): Promise<void> {
    this.cancel();
    return new Promise<void>((resolve, reject) => {
      const me = { reject };
      this.pending = me;
      this.bridge.signIn().then(
        (r) => {
          if (this.pending !== me) return; // cancelled meanwhile
          this.pending = null;
          this.persistent = r ? r.persistent : null;
          resolve();
        },
        (e: unknown) => { if (this.pending === me) { this.pending = null; reject(toAuthError(e)); } },
      );
    });
  }

  /** Only the page-side wait ends; main drops the old attempt when the next signIn() starts (or after 5 minutes). */
  cancel(): void {
    const p = this.pending;
    this.pending = null;
    p?.reject(new GoogleAuthError('cancelled', 'Google sign-in was cancelled.'));
  }

  getAccessToken(stale?: string): Promise<string> {
    return this.bridge.getAccessToken(stale).catch((e: unknown) => { throw toAuthError(e); });
  }

  /** main renews by itself (refresh token); a 401 token is simply asked for again. */
  refreshAccessToken(_stale: string): Promise<string> {
    return this.getAccessToken(_stale);
  }

  signOut(): Promise<void> {
    return this.bridge.signOut();
  }
}

/** Inside Electron (preload exposes `auth`): the system-browser flow. Otherwise the web popup flow, or null if unconfigured. */
export function createSessionAuth(): (TokenProvider & { signIn(prompt?: GooglePrompt): Promise<void>; cancel(): void }) | null {
  const bridge = (globalThis as { sanduqDesktop?: { auth?: DesktopAuthBridge } }).sanduqDesktop?.auth;
  return bridge ? new DesktopAuth(bridge) : createGoogleAuth();
}
