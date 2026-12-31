// @vitest-environment jsdom
import type { Vault } from 'sanduq-core/src/sanduq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleAuthError } from '../src/google/GoogleAuth';
import { FOCUS_MIN_INTERVAL_MS, PERIODIC_SYNC_MS, SAVE_DEBOUNCE_MS, SyncController } from '../src/sync/SyncController';
import { SyncEngine } from 'sanduq-sync/src/SyncEngine';
import { adoptRemote, FallbackLocalStorage, KvLocalVaultStorage } from '../src/sync/kvLocalStorage';
import { fakeEngine, memoryKv } from './syncFakes';

const vault = {} as Vault;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

let engine: ReturnType<typeof fakeEngine>;
let c: SyncController;
beforeEach(() => {
  vi.useFakeTimers();
  engine = fakeEngine();
});
afterEach(() => {
  c.stop();
  vi.useRealTimers();
});
const start = async (auth: ConstructorParameters<typeof SyncController>[1] = null, onChanged = () => {}) => {
  c = new SyncController(engine, auth);
  c.start(vault, onChanged);
  await tick();
};

describe('SyncController triggers', () => {
  it('syncs on unlock', async () => {
    await start();
    expect(engine.calls).toEqual(['sync']);
    expect(c.getSnapshot().indicator).toBe('synced');
  });

  it('edit: browser copy first, upload ~2 s after the last edit (debounced)', async () => {
    await start();
    engine.calls.length = 0;
    await c.saveLocal();
    expect(c.getSnapshot().indicator).toBe('pending');
    await tick(SAVE_DEBOUNCE_MS - 1);
    await c.saveLocal(); // a second edit restarts the timer
    await tick(SAVE_DEBOUNCE_MS - 1);
    expect(engine.calls).toEqual(['saveLocal', 'saveLocal']);
    await tick(1);
    expect(engine.calls).toEqual(['saveLocal', 'saveLocal', 'sync']);
    expect(c.getSnapshot().indicator).toBe('synced');
  });

  it('every 5 minutes and on tab focus (not more often than every 30 s)', async () => {
    await start();
    engine.calls.length = 0;
    window.dispatchEvent(new Event('focus'));
    await tick();
    expect(engine.calls).toEqual([]); // just synced
    await tick(FOCUS_MIN_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));
    await tick();
    expect(engine.calls).toEqual(['sync']);
    await tick(PERIODIC_SYNC_MS);
    expect(engine.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('stop (lock): no timers, no further syncs', async () => {
    await start();
    await c.saveLocal();
    c.stop();
    engine.calls.length = 0;
    window.dispatchEvent(new Event('focus'));
    await tick(PERIODIC_SYNC_MS * 2);
    expect(engine.calls).toEqual([]);
    expect(c.getSnapshot().indicator).toBe('idle');
  });

  it('merged: the screen is told to re-read the vault, status goes back to synced after 5 s', async () => {
    engine.state.result = { status: 'merged' };
    const onChanged = vi.fn();
    await start(null, onChanged);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().indicator).toBe('merged');
    await tick(5_000);
    expect(c.getSnapshot().indicator).toBe('synced');
  });
});

describe('SyncController sessions and errors', () => {
  it('authRequired: banner state, edits still go to the browser copy, no data lost', async () => {
    engine.state.result = { status: 'authRequired' };
    await start();
    expect(c.getSnapshot().indicator).toBe('authRequired');
    await c.saveLocal();
    expect(engine.saveLocal).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().indicator).toBe('authRequired'); // not hidden by «pending»
  });

  it('reconnect opens the Google window synchronously, then syncs', async () => {
    engine.state.result = { status: 'authRequired' };
    const signIn = vi.fn(() => Promise.resolve());
    await start({ signIn });
    engine.state.result = { status: 'uploaded' };
    c.reconnect();
    expect(signIn).toHaveBeenCalledTimes(1); // inside the same call (the click), before any await
    await tick();
    expect(c.getSnapshot().indicator).toBe('synced');
  });

  it('popup blocked is remembered for the banner text', async () => {
    engine.state.result = { status: 'authRequired' };
    await start({ signIn: () => Promise.reject(new GoogleAuthError('popup-blocked', 'x')) });
    c.reconnect();
    await tick();
    expect(c.getSnapshot().popupBlocked).toBe(true);
    expect(c.getSnapshot().indicator).toBe('authRequired');
  });

  it('offline: retries after retryAfterMs', async () => {
    engine.state.result = { status: 'offline', retryAfterMs: 5_000 };
    await start();
    expect(c.getSnapshot().indicator).toBe('offline');
    engine.state.result = { status: 'uploaded' };
    await tick(5_000);
    expect(c.getSnapshot().indicator).toBe('synced');
  });

  it('password changed elsewhere and other blocking states are surfaced, not hidden', async () => {
    engine.state.result = { status: 'needsPassword', remoteJson: 'x' };
    await start();
    expect(c.getSnapshot().indicator).toBe('needsPassword');
    engine.state.result = { status: 'remoteCorrupted' };
    await c.refresh();
    expect(c.getSnapshot()).toMatchObject({ indicator: 'problem', problem: 'remoteCorrupted' });
  });

  it('needsPassword carries whether the Drive file is this vault (sameVault) for the hint', async () => {
    engine.state.result = { status: 'needsPassword', remoteJson: 'x', sameVault: true };
    await start();
    expect(c.getSnapshot().sameVault).toBe(true);
    engine.state.result = { status: 'needsPassword', remoteJson: 'y', sameVault: false };
    await c.refresh();
    expect(c.getSnapshot().sameVault).toBe(false);
  });

  it('a failing browser copy rejects saveLocal (the screen warns) and does not schedule an upload', async () => {
    await start();
    engine.calls.length = 0;
    engine.saveLocal.mockRejectedValueOnce(new Error('idb'));
    await expect(c.saveLocal()).rejects.toThrow('idb');
    await tick(SAVE_DEBOUNCE_MS * 2);
    expect(engine.calls).toEqual([]);
  });
});

describe('storage unavailable', () => {
  it('falls back to memory: an edit is still marked dirty and uploaded to Drive', async () => {
    const broken = new KvLocalVaultStorage({ get: () => Promise.reject(new Error('blocked')), set: () => Promise.reject(new Error('blocked')) });
    const local = new FallbackLocalStorage(broken);
    const uploaded: string[] = [];
    const remote = {
      getInfo: async () => null,
      download: async () => { throw new Error('unused'); },
      upload: async (json: string) => (uploaded.push(json), { fileId: 'f', version: 1, modifiedTime: 1 }),
    };
    const engine = new SyncEngine({ remote, local, sodium: () => Promise.reject(new Error('unused')) });
    const v = { save: () => 'ENCRYPTED', expireTrash: () => false } as unknown as Vault;
    await engine.saveLocal(v);
    expect(local.degraded).toBe(true);
    expect((await engine.getState()).dirty).toBe(true);
    expect((await engine.sync(v)).status).toBe('uploaded');
    expect(uploaded).toEqual(['ENCRYPTED']);
  });
});

describe('browser copy storage', () => {
  it('keeps only the encrypted file and the non-secret sync state', async () => {
    const kv = memoryKv();
    const local = new KvLocalVaultStorage(kv);
    expect(await local.read()).toBeNull();
    expect(await local.readState()).toMatchObject({ remoteFileId: null, dirty: false });
    await local.write('{"format":"sanduq"}');
    await local.writeState({ remoteFileId: 'f', lastSyncedVersion: 3, lastSyncedAt: '2026-12-10T00:00:00.000Z', dirty: true });
    expect(await local.read()).toBe('{"format":"sanduq"}');
    expect(await local.readState()).toEqual({ remoteFileId: 'f', lastSyncedVersion: 3, lastSyncedAt: '2026-12-10T00:00:00.000Z', dirty: true });
    expect([...kv.data.keys()].sort()).toEqual(['sync-state', 'vault.sanduq']);
  });

  it('a corrupted state file reads as the empty state', async () => {
    const kv = memoryKv();
    kv.data.set('sync-state', '{not json');
    expect(await new KvLocalVaultStorage(kv).readState()).toMatchObject({ remoteFileId: null, lastSyncedVersion: null, dirty: false });
  });

  it('adoptRemote stores the file as a clean, already synced copy', async () => {
    const local = new KvLocalVaultStorage(memoryKv());
    await adoptRemote(local, 'json', { fileId: 'f', version: 7 }, Date.UTC(2026, 11, 10));
    expect(await local.read()).toBe('json');
    expect(await local.readState()).toEqual({ remoteFileId: 'f', lastSyncedVersion: 7, lastSyncedAt: '2026-12-10T00:00:00.000Z', dirty: false });
  });
});
