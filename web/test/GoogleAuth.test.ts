// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE } from 'sanduq-sync/src/GoogleDriveRemote';
import { AUTH_ENDPOINT, GoogleAuth, GoogleAuthError, OAUTH_CHANNEL } from '../src/google/GoogleAuth';

const CLIENT = 'client-123.apps.googleusercontent.com';
const REDIRECT = 'https://vault.example/oauth/callback';
const FAKE_TOKEN = 'fake-access-token';

// In-memory BroadcastChannel: delivers to the other instances of the same name, like the real one.
class FakeChannel {
  static all: FakeChannel[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  closed = false;
  constructor(readonly name: string) { FakeChannel.all.push(this); }
  postMessage(data: unknown) {
    for (const c of FakeChannel.all) if (c !== this && !c.closed && c.name === this.name) c.onmessage?.({ data } as MessageEvent);
  }
  close() { this.closed = true; }
}

let openedUrl: URL | null;
let tokeninfo: (url: string) => Promise<Response>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const goodInfo = (over: Record<string, unknown> = {}) =>
  json({ aud: CLIENT, scope: `openid ${DRIVE_FILE_SCOPE}`, expires_in: '3599', ...over });

/** What /oauth/callback does: relay the parsed fragment over the channel. */
function callback(data: Record<string, string>) {
  const ch = new FakeChannel(OAUTH_CHANNEL);
  ch.postMessage(data);
  ch.close();
}
const stateOf = () => openedUrl!.searchParams.get('state')!;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  FakeChannel.all = [];
  openedUrl = null;
  tokeninfo = async () => goodInfo();
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  vi.stubGlobal('open', (url: string) => { openedUrl = new URL(url); return {} as Window; });
  vi.stubGlobal('fetch', (url: string) => tokeninfo(url));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function signedIn(): Promise<GoogleAuth> {
  const auth = new GoogleAuth(CLIENT, REDIRECT);
  const p = auth.signIn();
  callback({ state: stateOf(), access_token: FAKE_TOKEN });
  await p;
  return auth;
}
const reasonOf = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof GoogleAuthError ? e.reason : 'other'));

describe('GoogleAuth', () => {
  it('opens the popup with drive.file only, implicit flow and a random state', async () => {
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    void auth.signIn().catch(() => {});
    expect(openedUrl!.origin + openedUrl!.pathname).toBe(AUTH_ENDPOINT);
    const q = openedUrl!.searchParams;
    expect(q.get('response_type')).toBe('token');
    expect(q.get('scope')).toBe(DRIVE_FILE_SCOPE);
    expect(q.get('client_id')).toBe(CLIENT);
    expect(q.get('redirect_uri')).toBe(REDIRECT);
    expect(q.get('state')).toMatch(/^[0-9a-f]{64}$/);
    const first = stateOf();
    void auth.signIn().catch(() => {});
    expect(stateOf()).not.toBe(first);
  });

  it('signOut() drops the token; the next sign-in asks which account, then it stops asking', async () => {
    const auth = await signedIn();
    await auth.signOut();
    expect(auth.hasToken()).toBe(false);
    const p = auth.signIn();
    expect(openedUrl!.searchParams.get('prompt')).toBe('select_account');
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    await p;
    void auth.signIn().catch(() => {});
    expect(openedUrl!.searchParams.get('prompt')).toBeNull();
  });

  it('stores the token in memory after a valid callback', async () => {
    const auth = await signedIn();
    expect(auth.hasToken()).toBe(true);
    expect(await auth.getAccessToken()).toBe(FAKE_TOKEN);
  });

  it('ignores a callback with a wrong state and keeps waiting', async () => {
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    const p = auth.signIn();
    callback({ state: 'forged', access_token: FAKE_TOKEN });
    await flush();
    expect(auth.hasToken()).toBe(false);
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    await p;
    expect(auth.hasToken()).toBe(true);
  });

  it('rejects a token issued to another client (aud)', async () => {
    tokeninfo = async () => goodInfo({ aud: 'other-client' });
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    const p = reasonOf(auth.signIn());
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    expect(await p).toBe('invalid-token');
    expect(auth.hasToken()).toBe(false);
  });

  it('reports scope-denied when drive.file was not granted', async () => {
    tokeninfo = async () => goodInfo({ scope: 'openid' });
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    const p = reasonOf(auth.signIn());
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    expect(await p).toBe('scope-denied');
    expect(auth.hasToken()).toBe(false);
  });

  it('maps access_denied, tokeninfo rejection and network failure', async () => {
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    let p = reasonOf(auth.signIn());
    callback({ state: stateOf(), error: 'access_denied' });
    expect(await p).toBe('access-denied');

    tokeninfo = async () => json({ error: 'invalid_token' }, 400);
    p = reasonOf(auth.signIn());
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    expect(await p).toBe('invalid-token');

    tokeninfo = async () => { throw new TypeError('offline'); };
    p = reasonOf(auth.signIn());
    callback({ state: stateOf(), access_token: FAKE_TOKEN });
    expect(await p).toBe('network');
  });

  it('reports popup-blocked when window.open returns null', async () => {
    vi.stubGlobal('open', () => null);
    expect(await reasonOf(new GoogleAuth(CLIENT, REDIRECT).signIn())).toBe('popup-blocked');
  });

  it('cancel() rejects the waiting sign-in as cancelled', async () => {
    const auth = new GoogleAuth(CLIENT, REDIRECT);
    const p = reasonOf(auth.signIn());
    auth.cancel();
    expect(await p).toBe('cancelled');
  });

  it('needs a user gesture once the token has expired (no silent refresh)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const auth = await signedIn();
    vi.advanceTimersByTime(3600_000);
    expect(auth.hasToken()).toBe(false);
    await expect(auth.getAccessToken()).rejects.toMatchObject({ reason: 'needs-user-gesture', kind: 'unauthorized' });
    await expect(auth.refreshAccessToken(FAKE_TOKEN)).rejects.toMatchObject({ reason: 'needs-user-gesture' });
  });

  it('after a 401 drops the stale token', async () => {
    const auth = await signedIn();
    await expect(auth.refreshAccessToken(FAKE_TOKEN)).rejects.toMatchObject({ reason: 'needs-user-gesture' });
    expect(auth.hasToken()).toBe(false);
  });
});
