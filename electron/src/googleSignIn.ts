// Google sign-in for the Electron shell (ADR 0007): system browser + loopback 127.0.0.1 + PKCE; the contract is in
// the header of packages/sync/src/GoogleInstalledAuth.ts. The refresh token stays in main; the renderer gets only
// access tokens over narrow IPC. Never log URLs with `code`, tokens, the verifier or the client secret.
import { join } from 'node:path';
import { app, ipcMain, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import {
  GoogleAuthError, InstalledTokenProvider, buildAuthUrl, createPkce, createState, exchangeCode,
  type GoogleAuthErrorKind, type InstalledClientConfig,
} from 'sanduq-sync/src/GoogleInstalledAuth';
import { RemoteStorageError } from 'sanduq-sync/src/syncTypes';
import { CHANNELS, SIGN_IN_TIMEOUT_MS, loadConfig, waitForRedirect } from './loopback.js';
import { isAppUrl, isSafeExternalUrl } from './policy.js';
import { SafeStorageRefreshTokenStore } from './refreshTokenStore.js';

/** Reasons the web DesktopAuth turns back into GoogleAuthReason (web/src/google/desktopAuth.ts). */
const reasonOf: Record<GoogleAuthErrorKind, string> = {
  reauth_required: 'needs-user-gesture', access_denied: 'access-denied', scope_denied: 'scope-denied',
  state_mismatch: 'invalid-token', misconfigured: 'not-configured', transient: 'network', protocol: 'invalid-token', cancelled: 'cancelled',
};
const fail = (reason: string): never => { throw new Error(`sanduq-auth:${reason}`); };

/** Only our own app:// page may call. */
const fromApp = (e: IpcMainInvokeEvent): boolean => e.senderFrame !== null && isAppUrl(e.senderFrame.url);

/**
 * Registers the three auth channels. sanduq.oauth.json is looked up in: userData (the user's own file), next to the
 * app (resources/, where the release build puts the SANDUQ_OAUTH_JSON secret), the repo root (dev). First hit wins.
 */
export function registerGoogleSignIn(): void {
  const configDirs = [app.getPath('userData'), process.resourcesPath, join(import.meta.dirname, '..', '..')];
  const store = new SafeStorageRefreshTokenStore(safeStorage, join(app.getPath('userData'), 'google-refresh-token.bin'));
  let provider: InstalledTokenProvider | null = null;
  let cfg: InstalledClientConfig | null = null;
  let current: AbortController | null = null; // a new sign-in supersedes a pending one (the UI's cancel is local)
  const config = async () => (cfg ??= await loadConfig(configDirs)) ?? fail('not-configured');

  ipcMain.handle(CHANNELS.signIn, async (e): Promise<{ persistent: boolean }> => {
    if (!fromApp(e)) return fail('cancelled');
    current?.abort();
    const mine = (current = new AbortController());
    try {
      const c = await config();
      const pkce = await createPkce();
      const state = createState();
      const { code, port } = await waitForRedirect(state, (p) => {
        const url = buildAuthUrl({ clientId: c.clientId, port: p, challenge: pkce.challenge, state });
        if (isSafeExternalUrl(url)) void shell.openExternal(url);
      }, SIGN_IN_TIMEOUT_MS, mine.signal);
      const tokens = await exchangeCode(c, { code, verifier: pkce.verifier, port });
      provider = new InstalledTokenProvider(c, store);
      await provider.adopt(tokens);
      return { persistent: store.persistent };
    } catch (err) {
      return fail(err instanceof GoogleAuthError ? reasonOf[err.kind] : 'invalid-token');
    } finally { if (current === mine) current = null; }
  });

  ipcMain.handle(CHANNELS.token, async (e, stale: unknown): Promise<string> => {
    if (!fromApp(e)) return fail('needs-user-gesture');
    try {
      provider ??= new InstalledTokenProvider(await config(), store);
      return typeof stale === 'string' ? await provider.refreshAccessToken(stale) : await provider.getAccessToken();
    } catch (err) {
      return fail(err instanceof RemoteStorageError && err.kind === 'transient' ? 'network' : 'needs-user-gesture');
    }
  });

  ipcMain.handle(CHANNELS.signOut, async (e): Promise<void> => {
    if (!fromApp(e)) return;
    provider = null;
    await store.clear();
  });
}
