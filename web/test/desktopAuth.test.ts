// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoogleAuthError } from '../src/google/GoogleAuth';
import { DesktopAuth, createSessionAuth, type DesktopAuthBridge } from '../src/google/desktopAuth';

// What Electron's invoke() throws when main rejects with Error('sanduq-auth:<reason>').
const wrapped = (reason: string) => new Error(`Error invoking remote method 'sanduq:auth:token': Error: sanduq-auth:${reason}`);

function bridge(over: Partial<DesktopAuthBridge> = {}): DesktopAuthBridge {
  return {
    signIn: vi.fn().mockResolvedValue({ persistent: true }),
    getAccessToken: vi.fn().mockResolvedValue('fake-access'),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...over,
  };
}

afterEach(() => { delete (globalThis as { sanduqDesktop?: unknown }).sanduqDesktop; });

describe('createSessionAuth', () => {
  it('uses the desktop bridge when the preload exposes auth', () => {
    (globalThis as { sanduqDesktop?: unknown }).sanduqDesktop = { auth: bridge() };
    expect(createSessionAuth()).toBeInstanceOf(DesktopAuth);
  });
  it('keeps the web popup flow otherwise (null here: no VITE_GOOGLE_CLIENT_ID)', () => {
    expect(createSessionAuth()).not.toBeInstanceOf(DesktopAuth);
    (globalThis as { sanduqDesktop?: unknown }).sanduqDesktop = { platform: 'win32', version: '1' };
    expect(createSessionAuth()).not.toBeInstanceOf(DesktopAuth);
  });
});

describe('DesktopAuth', () => {
  it('signIn records whether the token persists; tokens come from the bridge', async () => {
    const b = bridge({ signIn: vi.fn().mockResolvedValue({ persistent: false }) });
    const a = new DesktopAuth(b);
    await a.signIn();
    expect(a.persistent).toBe(false);
    expect(await a.getAccessToken()).toBe('fake-access');
  });

  it('maps main errors to GoogleAuthReason', async () => {
    const a = new DesktopAuth(bridge({ signIn: vi.fn().mockRejectedValue(wrapped('access-denied')) }));
    await expect(a.signIn()).rejects.toMatchObject({ reason: 'access-denied' });
    const e = await new DesktopAuth(bridge({ getAccessToken: vi.fn().mockRejectedValue(wrapped('needs-user-gesture')) }))
      .getAccessToken().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoogleAuthError);
    expect(e).toMatchObject({ reason: 'needs-user-gesture', kind: 'unauthorized' });
    await expect(new DesktopAuth(bridge({ signIn: vi.fn().mockRejectedValue(new Error('boom')) })).signIn())
      .rejects.toMatchObject({ reason: 'invalid-token' });
    await expect(new DesktopAuth(bridge({ signIn: vi.fn().mockRejectedValue(wrapped('not-configured')) })).signIn())
      .rejects.toMatchObject({ reason: 'not-configured' });
  });

  it('cancel() ends the wait locally, and a late result is ignored', async () => {
    let finish!: (v: { persistent: boolean }) => void;
    const a = new DesktopAuth(bridge({ signIn: () => new Promise((r) => { finish = r; }) }));
    const p = a.signIn();
    a.cancel();
    await expect(p).rejects.toMatchObject({ reason: 'cancelled' });
    finish({ persistent: true });
    await Promise.resolve();
    expect(a.persistent).toBeNull();
  });

  it('after a 401 the stale token is passed to main so it renews', async () => {
    const b = bridge();
    await new DesktopAuth(b).refreshAccessToken('old');
    expect(b.getAccessToken).toHaveBeenCalledWith('old');
  });
});
