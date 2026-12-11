import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GoogleAuthError } from 'sanduq-sync/src/GoogleInstalledAuth';
import { judgeLoopbackRequest, loadConfig, parseOAuthConfig, waitForRedirect } from '../src/loopback.js';
import { SafeStorageRefreshTokenStore, type SafeStorageLike } from '../src/refreshTokenStore.js';

describe('judgeLoopbackRequest', () => {
  const ok = (url: string, over: { method?: string; host?: string } = {}) =>
    judgeLoopbackRequest(over.method ?? 'GET', over.host ?? '127.0.0.1:5000', url, 5000, 'st');
  it('accepts the redirect', () => expect(ok('/?code=abc&state=st')).toEqual({ kind: 'code', code: 'abc' }));
  it('rejects a foreign Host (DNS rebinding)', () => {
    expect(ok('/?code=abc&state=st', { host: 'evil.test:5000' })).toEqual({ kind: 'reject', status: 400 });
    expect(ok('/?code=abc&state=st', { host: 'localhost:5000' })).toEqual({ kind: 'reject', status: 400 });
    expect(judgeLoopbackRequest('GET', undefined, '/', 5000, 'st')).toEqual({ kind: 'reject', status: 400 });
  });
  it('rejects non-GET', () => expect(ok('/?code=abc&state=st', { method: 'POST' })).toEqual({ kind: 'reject', status: 405 }));
  it('ignores other paths', () => {
    expect(ok('/favicon.ico')).toEqual({ kind: 'ignore' });
    expect(ok('/other?code=abc&state=st')).toEqual({ kind: 'ignore' });
  });
  it('reports a state mismatch and a denial as errors', () => {
    expect(ok('/?code=abc&state=bad')).toMatchObject({ kind: 'error', error: { kind: 'state_mismatch' } });
    expect(ok('/?error=access_denied&state=st')).toMatchObject({ kind: 'error', error: { kind: 'access_denied' } });
  });
});

describe('waitForRedirect (real loopback socket)', () => {
  it('serves one redirect, 404 for others, then closes', async () => {
    let base = '';
    const p = waitForRedirect('st', (port) => { base = `http://127.0.0.1:${port}`; });
    await vi_tick(() => base !== '');
    expect((await fetch(`${base}/favicon.ico`)).status).toBe(404);
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405);
    const page = await fetch(`${base}/?code=abc&state=st`);
    expect(page.status).toBe(200);
    expect(await page.text()).not.toMatch(/https?:\/\/|<script|<link|<img/);
    await expect(p).resolves.toMatchObject({ code: 'abc' });
    await expect(fetch(`${base}/`)).rejects.toThrow();
  });
  it('times out and can be aborted as cancelled', async () => {
    await expect(waitForRedirect('st', () => undefined, 20)).rejects.toMatchObject({ kind: 'cancelled' });
    const ctl = new AbortController();
    const p = waitForRedirect('st', () => ctl.abort(), 60_000, ctl.signal);
    await expect(p).rejects.toBeInstanceOf(GoogleAuthError);
  });
});

async function vi_tick(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
}

describe('parseOAuthConfig', () => {
  it('reads the Cloud Console desktop JSON', () => {
    expect(parseOAuthConfig('{"installed":{"client_id":"id","client_secret":"sec"}}')).toEqual({ clientId: 'id', clientSecret: 'sec' });
  });
  it('rejects web clients, placeholders and junk', () => {
    expect(parseOAuthConfig('{"web":{"client_id":"id"}}')).toBeNull();
    expect(parseOAuthConfig('{"installed":{"client_id":"…your id"}}')).toBeNull();
    expect(parseOAuthConfig('not json')).toBeNull();
  });
  it('loadConfig takes the first directory that has a valid file', async () => {
    const a = await mkdtemp(join(tmpdir(), 'sq-a-'));
    const b = await mkdtemp(join(tmpdir(), 'sq-b-'));
    try {
      await writeFile(join(b, 'sanduq.oauth.json'), '{"installed":{"client_id":"id-b"}}');
      expect(await loadConfig([a, b])).toEqual({ clientId: 'id-b', clientSecret: '' });
      expect(await loadConfig([a])).toBeNull();
    } finally { await rm(a, { recursive: true }); await rm(b, { recursive: true }); }
  });
});

// Fake safeStorage: "encryption" is a reversible prefix, enough to see what reaches the disk.
function fakeStorage(over: Partial<SafeStorageLike> = {}): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`),
    decryptString: (b) => b.toString().replace(/^enc:/, ''),
    ...over,
  };
}

describe('SafeStorageRefreshTokenStore', () => {
  let dir: string;
  let file: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'sq-store-')); file = join(dir, 'rt.bin'); });
  afterEach(async () => { await rm(dir, { recursive: true }); });

  it('persists encrypted and survives a restart', async () => {
    const s = new SafeStorageRefreshTokenStore(fakeStorage(), file);
    expect(s.persistent).toBe(true);
    await s.set('rt-1');
    expect((await readFile(file)).toString()).toBe('enc:rt-1');
    expect(await new SafeStorageRefreshTokenStore(fakeStorage(), file).get()).toBe('rt-1');
  });

  it.each([
    ['encryption unavailable', { isEncryptionAvailable: () => false }],
    ['basic_text backend', { getSelectedStorageBackend: () => 'basic_text' }],
  ])('%s: memory only, nothing on disk', async (_n, over) => {
    const s = new SafeStorageRefreshTokenStore(fakeStorage(over), file);
    expect(s.persistent).toBe(false);
    await s.set('rt-1');
    expect(await s.get()).toBe('rt-1');
    await expect(readFile(file)).rejects.toThrow();
    expect(await new SafeStorageRefreshTokenStore(fakeStorage(over), file).get()).toBeNull();
  });

  it('a real backend name still persists', () => {
    expect(new SafeStorageRefreshTokenStore(fakeStorage({ getSelectedStorageBackend: () => 'gnome_libsecret' }), file).persistent).toBe(true);
  });

  it('does not read a file written earlier once the backend became basic_text', async () => {
    await writeFile(file, 'enc:old');
    expect(await new SafeStorageRefreshTokenStore(fakeStorage({ getSelectedStorageBackend: () => 'basic_text' }), file).get()).toBeNull();
  });

  it('undecryptable file means signed out; clear removes file and memory', async () => {
    await writeFile(file, 'junk');
    const bad = fakeStorage({ decryptString: () => { throw new Error('no key'); } });
    expect(await new SafeStorageRefreshTokenStore(bad, file).get()).toBeNull();
    const s = new SafeStorageRefreshTokenStore(fakeStorage(), file);
    await s.set('rt-2');
    await s.clear();
    expect(await s.get()).toBeNull();
    await expect(readFile(file)).rejects.toThrow();
  });
});
