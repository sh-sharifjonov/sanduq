import {
  GoogleAuthError, InstalledTokenProvider, buildAuthUrl, createPkce, createState, exchangeCode, parseRedirect,
  refreshTokens, type RefreshTokenStore,
} from '../src/GoogleInstalledAuth';
import { DRIVE_APPDATA_SCOPE, type FetchLike } from '../src/GoogleDriveRemote';
import { RemoteStorageError } from '../src/syncTypes';

const cfg = { clientId: 'test-client-id', clientSecret: 'test-client-secret' };
const reply = (status: number, body: unknown): FetchLike =>
  jest.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as FetchLike;
const ok = { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope: DRIVE_APPDATA_SCOPE };
const kindOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as GoogleAuthError).kind;

describe('PKCE and state', () => {
  it('verifier and challenge are 43 base64url chars; RFC 7636 Appendix B vector matches', async () => {
    const { verifier, challenge } = await createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await createPkce()).verifier).not.toBe(verifier);
    const real = (globalThis as unknown as { crypto: { getRandomValues: (a: Uint8Array) => Uint8Array } }).crypto;
    const spy = jest.spyOn(real, 'getRandomValues').mockImplementation(((a: Uint8Array) => {
      a.set([116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186,
        22, 212, 37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121]);
      return a;
    }) as never);
    const rfc = await createPkce();
    spy.mockRestore();
    expect(rfc.verifier).toBe('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(rfc.challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('state has 256 bits', () => expect(createState()).toMatch(/^[A-Za-z0-9_-]{43}$/));
});

describe('buildAuthUrl', () => {
  it('has the required parameters and only the drive.appdata scope', () => {
    const u = new URL(buildAuthUrl({ clientId: 'cid', port: 51234, challenge: 'ch', state: 'st' }));
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const q = u.searchParams;
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:51234');
    expect(q.get('scope')).toBe(DRIVE_APPDATA_SCOPE);
    expect(q.get('response_type')).toBe('code');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('access_type')).toBe('offline');
    expect(q.get('prompt')).toBe('consent');
    expect(q.get('state')).toBe('st');
    expect(q.get('client_secret')).toBeNull();
  });
  it('rejects a bad port', () =>
    expect(() => buildAuthUrl({ clientId: 'c', port: 0, challenge: 'c', state: 's' })).toThrow(GoogleAuthError));
});

describe('parseRedirect', () => {
  it('returns the code when state matches', () => expect(parseRedirect('/?code=abc&state=S', 'S')).toBe('abc'));
  it('ignores unrelated requests', () => {
    expect(parseRedirect('/favicon.ico', 'S')).toBeNull();
    expect(parseRedirect('/', 'S')).toBeNull();
  });
  it('rejects state mismatch, including on error responses', () => {
    expect(() => parseRedirect('/?code=abc&state=X', 'S')).toThrow(expect.objectContaining({ kind: 'state_mismatch' }));
    expect(() => parseRedirect('/?error=access_denied&state=X', 'S')).toThrow(expect.objectContaining({ kind: 'state_mismatch' }));
    expect(() => parseRedirect('/?code=abc', 'S')).toThrow(expect.objectContaining({ kind: 'state_mismatch' }));
  });
  it('maps error=access_denied and other errors', () => {
    expect(() => parseRedirect('/?error=access_denied&state=S', 'S')).toThrow(expect.objectContaining({ kind: 'access_denied' }));
    expect(() => parseRedirect('/?error=server_error&state=S', 'S')).toThrow(expect.objectContaining({ kind: 'protocol' }));
  });
});

describe('exchangeCode / refreshTokens', () => {
  it('exchanges the code with PKCE verifier and the same redirect_uri', async () => {
    const f = reply(200, ok);
    const t = await exchangeCode(cfg, { code: 'C', verifier: 'V', port: 4000 }, { fetchFn: f, now: () => 1000 });
    expect(t).toEqual({ accessToken: 'AT', refreshToken: 'RT', expiresAt: 1000 + 3_600_000 });
    const [url, init] = (f as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const b = new URLSearchParams(init.body);
    expect(b.get('grant_type')).toBe('authorization_code');
    expect(b.get('code_verifier')).toBe('V');
    expect(b.get('redirect_uri')).toBe('http://127.0.0.1:4000');
    expect(b.get('client_secret')).toBe('test-client-secret');
  });
  it('rejects a grant without drive.appdata', async () => {
    const args = { code: 'C', verifier: 'V', port: 1 };
    expect(await kindOf(exchangeCode(cfg, args, { fetchFn: reply(200, { ...ok, scope: 'openid' }) }))).toBe('scope_denied');
    expect(await kindOf(exchangeCode(cfg, args, { fetchFn: reply(200, { ...ok, scope: undefined }) }))).toBe('scope_denied');
  });
  it('requires a refresh token on exchange', async () => {
    const f = reply(200, { ...ok, refresh_token: undefined });
    expect(await kindOf(exchangeCode(cfg, { code: 'C', verifier: 'V', port: 1 }, { fetchFn: f }))).toBe('protocol');
  });
  it('refresh: ok without scope or new refresh token', async () => {
    const t = await refreshTokens(cfg, 'RT', { fetchFn: reply(200, { access_token: 'AT2', expires_in: 10 }), now: () => 0 });
    expect(t).toEqual({ accessToken: 'AT2', refreshToken: undefined, expiresAt: 10_000 });
  });
  it('refresh: wrong scope in response is rejected', async () => {
    expect(await kindOf(refreshTokens(cfg, 'RT', { fetchFn: reply(200, { ...ok, scope: 'x' }) }))).toBe('scope_denied');
  });
  it('invalid_grant -> reauth_required; invalid_client -> misconfigured; 5xx and network -> transient', async () => {
    expect(await kindOf(refreshTokens(cfg, 'RT', { fetchFn: reply(400, { error: 'invalid_grant' }) }))).toBe('reauth_required');
    expect(await kindOf(refreshTokens(cfg, 'RT', { fetchFn: reply(401, { error: 'invalid_client' }) }))).toBe('misconfigured');
    expect(await kindOf(refreshTokens(cfg, 'RT', { fetchFn: reply(503, {}) }))).toBe('transient');
    const down = (async () => { throw new TypeError('x'); }) as FetchLike;
    expect(await kindOf(refreshTokens(cfg, 'RT', { fetchFn: down }))).toBe('transient');
    expect(await kindOf(refreshTokens({ clientId: '', clientSecret: '' }, 'RT'))).toBe('misconfigured');
  });
  it('error messages never contain secrets', async () => {
    const e = await refreshTokens(cfg, 'SECRET-RT', { fetchFn: reply(400, { error: 'invalid_grant' }) }).catch((x) => x as Error) as Error;
    expect(JSON.stringify([e.message, String(e)])).not.toMatch(/SECRET-RT|test-client-secret/);
  });
});

describe('InstalledTokenProvider', () => {
  const memStore = (rt: string | null): RefreshTokenStore & { v: string | null } => ({
    v: rt,
    async get() { return this.v; },
    async set(t: string) { this.v = t; },
    async clear() { this.v = null; },
  });
  it('caches, then refreshes after expiry', async () => {
    let now = 0;
    const f = reply(200, { access_token: 'AT', expires_in: 3600 });
    const p = new InstalledTokenProvider(cfg, memStore('RT'), { fetchFn: f, now: () => now });
    await p.getAccessToken(); await p.getAccessToken();
    expect(f).toHaveBeenCalledTimes(1);
    now = 3_600_000;
    await p.getAccessToken();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('invalid_grant -> unauthorized and the stored token is cleared', async () => {
    const s = memStore('RT');
    const p = new InstalledTokenProvider(cfg, s, { fetchFn: reply(400, { error: 'invalid_grant' }) });
    await expect(p.getAccessToken()).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(s.v).toBeNull();
    await expect(p.getAccessToken()).rejects.toBeInstanceOf(RemoteStorageError);
  });
  it('adopt stores the refresh token and serves the access token without network', async () => {
    const s = memStore(null);
    const f = reply(500, {});
    const p = new InstalledTokenProvider(cfg, s, { fetchFn: f, now: () => 0 });
    await p.adopt({ accessToken: 'AT', refreshToken: 'RT', expiresAt: 3_600_000 });
    expect(await p.getAccessToken()).toBe('AT');
    expect(s.v).toBe('RT');
    expect(f).not.toHaveBeenCalled();
  });
});
