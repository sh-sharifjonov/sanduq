// @vitest-environment jsdom
// Browser (not Electron): the vault comes only from Drive; an encrypted copy lives only while edits are unsent.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault, rotationStubs } from './fakeVault';
import { App } from '../src/App';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { SyncController } from '../src/sync/SyncController';
import { FallbackLocalStorage } from '../src/sync/kvLocalStorage';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { fakeEngine, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PASSWORD = 'correct horse battery';
const FILE = 'drive-file';
const stubVault = fakeVault([]) as unknown as Vault;
const vaults = (open = vi.fn(async (_j: string, p: string) => { if (p !== PASSWORD) throw new VaultOpenError('wrong-password'); return stubVault; })): VaultService & { open: typeof open } =>
  ({ create: async () => ({ json: FILE, vault: stubVault }), open, ...rotationStubs });

function remoteWith(file: string | null, over: Partial<RemoteVaultStorage> = {}): RemoteVaultStorage & { uploaded: string[] } {
  const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
  const uploaded: string[] = [];
  return { uploaded, getInfo: async () => (file === null ? null : info), download: async () => ({ json: file ?? '', info }),
    upload: async (json) => { uploaded.push(json); return info; }, ...over };
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => { container = document.body.appendChild(document.createElement('div')); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? '';
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (n: number) => container.querySelectorAll('input[type=password]')[n] ?? null;
function type(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function start(d: Partial<FlowDeps> & Pick<FlowDeps, 'remote' | 'vaults'>) {
  const engine = fakeEngine();
  const deps: FlowDeps = { auth: { signIn: () => Promise.resolve(), cancel: () => {} }, local: memoryLocal(), engine, generate: () => 'x', driveOnly: true, ...d };
  act(() => root.render(<App deps={deps} />));
  act(() => button(strings.signIn).click());
  await flush();
  return { deps, engine: deps.engine as typeof engine };
}
async function unlock() {
  type(field(0), PASSWORD);
  act(() => button(strings.open).click());
  await flush();
  await flush();
}

describe('web is Drive-only', () => {
  it('unlock downloads from Drive (engine.downloadRemote) and does not persist a copy', async () => {
    const engine = fakeEngine();
    engine.downloadRemote.mockResolvedValue(FILE);
    const local = memoryLocal();
    const v = vaults();
    const deps: FlowDeps = { auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote: remoteWith(FILE), vaults: v, local, engine, generate: () => 'x', driveOnly: true };
    act(() => root.render(<App deps={deps} />));
    act(() => button(strings.signIn).click());
    await flush();
    await unlock();
    expect(v.open).toHaveBeenCalledWith(FILE, PASSWORD);
    expect(text()).toContain(strings.emptyVaultTitle);
    expect(await local.read()).toBeNull();
  });

  it('no vault in Drive: create uploads it and keeps no browser copy', async () => {
    const remote = remoteWith(null);
    const local = memoryLocal();
    await start({ remote, vaults: vaults(), local });
    type(field(0), PASSWORD);
    type(field(1), PASSWORD);
    act(() => container.querySelectorAll('input[type=checkbox]').forEach((c) => (c as HTMLInputElement).click())); // understood on, emergency kit off
    act(() => button(strings.createVault).click());
    await flush();
    await flush();
    expect(remote.uploaded).toEqual([FILE]);
    expect(await local.read()).toBeNull();
    expect(await local.readState()).toMatchObject({ remoteFileId: 'f1', lastSyncedVersion: 1, dirty: false });
    expect(text()).toContain(strings.emptyVaultTitle);
  });

  it('create: a failed upload keeps the encrypted new vault as a pending copy', async () => {
    const remote = remoteWith(null, { upload: () => Promise.reject(new TypeError('Failed to fetch')) });
    const local = memoryLocal();
    await start({ remote, vaults: vaults(), local });
    type(field(0), PASSWORD);
    type(field(1), PASSWORD);
    act(() => container.querySelectorAll('input[type=checkbox]').forEach((c) => (c as HTMLInputElement).click())); // understood on, emergency kit off
    act(() => button(strings.createVault).click());
    await flush();
    await flush();
    expect(container.querySelector('[role=alert]')?.textContent).toBe(strings.saveFailed);
    expect(await local.read()).toBe(FILE);
    expect((await local.readState()).dirty).toBe(true);
  });

  it('Drive unreachable: the offline message, nothing to unlock, even with a pending copy', async () => {
    const local = memoryLocal();
    await local.write('PENDING');
    const remote = remoteWith(FILE, { getInfo: () => Promise.reject(new TypeError('Failed to fetch')) });
    await start({ remote, vaults: vaults(), local });
    expect(container.querySelector('[role=alert]')?.textContent).toBe(strings.webOffline);
    expect(field(0)).toBeNull();
    expect(text()).toContain('Веб-версия работает только через Google Drive');
  });

  it('old browser copy: opened, synced, then deleted when clean', async () => {
    const local = memoryLocal();
    await local.write('OLD-COPY');
    const v = vaults();
    const { engine } = await start({ remote: remoteWith(FILE), vaults: v, local });
    await unlock();
    expect(v.open).toHaveBeenCalledWith('OLD-COPY', PASSWORD);
    expect(engine.downloadRemote).not.toHaveBeenCalled();
    expect(engine.calls).toContain('sync');
    expect(engine.discardLocalIfClean).toHaveBeenCalled();
  });

  it('no «open browser copy» button on the welcome screen', async () => {
    const local = memoryLocal();
    await local.write('OLD-COPY');
    act(() => root.render(<App deps={{ auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote: remoteWith(FILE), vaults: vaults(), local, engine: fakeEngine(), generate: () => 'x', driveOnly: true }} />));
    await flush();
    expect(button(strings.openFromBrowser)).toBeUndefined();
  });
});

describe('SyncController in Drive-only mode', () => {
  const vault = {} as Vault;
  const run = async (result: Parameters<typeof fakeEngine>[0]) => {
    const engine = fakeEngine(result);
    const c = new SyncController(engine, null, Date.now, null, true);
    c.start(vault, () => {});
    await vi.waitFor(() => expect(engine.sync).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    c.stop();
    return engine;
  };
  it('the pending copy is deleted after a successful upload', async () => {
    expect((await run({ status: 'uploaded' })).discardLocalIfClean).toHaveBeenCalled();
    expect((await run({ status: 'upToDate' })).discardLocalIfClean).toHaveBeenCalled();
  });
  it('the pending copy stays while Drive is unreachable or a problem is open', async () => {
    expect((await run({ status: 'offline' })).discardLocalIfClean).not.toHaveBeenCalled();
    expect((await run({ status: 'differentVault' })).discardLocalIfClean).not.toHaveBeenCalled();
  });
  it('Electron / non-Drive-only never deletes the local file', async () => {
    const engine = fakeEngine({ status: 'uploaded' });
    const c = new SyncController(engine, null);
    c.start(vault, () => {});
    await vi.waitFor(() => expect(engine.sync).toHaveBeenCalled());
    c.stop();
    expect(engine.discardLocalIfClean).not.toHaveBeenCalled();
  });
});

describe('storage choice', () => {
  afterEach(() => { delete (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop; vi.resetModules(); });
  it('browser: Drive-only with the IndexedDB fallback storage', async () => {
    vi.resetModules();
    const m = await import('../src/App');
    expect(m.defaultDeps.driveOnly).toBe(true);
    const { FallbackLocalStorage: F } = await import('../src/sync/kvLocalStorage');
    expect(m.defaultDeps.local).toBeInstanceOf(F);
  });
  it('Electron bridge: ElectronLocalStorage, not Drive-only', async () => {
    (window as unknown as { sanduqDesktop: unknown }).sanduqDesktop = { vaultFile: { read: async () => null, readState: async () => null, write: async () => {}, writeState: async () => {}, open: async () => false, saveAs: async () => false, path: async () => null } };
    vi.resetModules();
    const m = await import('../src/App');
    const { ElectronLocalStorage } = await import('../src/sync/electronLocalStorage');
    expect(m.defaultDeps.driveOnly).toBe(false);
    expect(m.defaultDeps.local).toBeInstanceOf(ElectronLocalStorage);
  });
  it('deleteVault removes the file but keeps the sync state, also through the fallback', async () => {
    const local = new FallbackLocalStorage(memoryLocal());
    await local.write('X');
    await local.writeState({ remoteFileId: 'f', lastSyncedVersion: 2, lastSyncedAt: null, dirty: false });
    await local.deleteVault();
    expect(await local.read()).toBeNull();
    expect((await local.readState()).remoteFileId).toBe('f');
  });
});

describe('Google sign-in while waiting (owner report: the button did not react)', () => {
  it('stays clickable; a second click starts a fresh attempt and the first one\'s late rejection is ignored', async () => {
    const attempts: { reject: (e: unknown) => void; resolve: () => void }[] = [];
    const signIn = vi.fn(() => new Promise<void>((resolve, reject) => { attempts.push({ resolve, reject }); }));
    const v = vaults();
    act(() => root.render(<App deps={{ auth: { signIn, cancel: () => {} }, remote: remoteWith(FILE), vaults: v, local: memoryLocal(), engine: fakeEngine(), generate: () => 'x', driveOnly: true }} />));
    act(() => button(strings.signIn).click());
    expect(text()).toContain(strings.signInWaiting);
    expect(button(strings.signIn).disabled).toBe(false);
    act(() => button(strings.signIn).click());
    expect(signIn).toHaveBeenCalledTimes(2);
    await act(async () => { attempts[0]!.reject(new Error('superseded')); });
    expect(text()).toContain(strings.signInWaiting); // the old attempt does not overwrite the new one
    await act(async () => { attempts[1]!.resolve(); });
    await flush();
    await flush();
    expect(field(0)).not.toBeNull(); // the new attempt went on to the unlock screen
  });
});

describe('lock screen «Сменить» in the browser: another Google account', () => {
  const setup = async (local = memoryLocal()) => {
    const signIn = vi.fn(() => Promise.resolve());
    const forget = vi.fn();
    const engine = fakeEngine();
    engine.downloadRemote.mockResolvedValue(FILE);
    act(() => root.render(<App deps={{ auth: { signIn, cancel: () => {}, forget }, remote: remoteWith(FILE), vaults: vaults(), local, engine, generate: () => 'x', driveOnly: true }} />));
    act(() => button(strings.signIn).click());
    await flush();
    return { signIn, forget };
  };
  it('forgets the account and the next sign-in shows the account picker', async () => {
    const { signIn, forget } = await setup();
    act(() => button(strings.plateSwitch).click());
    await flush();
    expect(forget).toHaveBeenCalledTimes(1);
    act(() => button(strings.signIn).click());
    expect(signIn).toHaveBeenLastCalledWith('select_account');
  });
  it('refuses while the browser copy holds unsent edits and says why', async () => {
    const local = memoryLocal();
    const { forget } = await setup(local);
    await act(async () => { await local.write('unsent-encrypted-copy'); });
    act(() => button(strings.plateSwitch).click());
    await flush();
    expect(forget).not.toHaveBeenCalled();
    expect(text()).toContain(strings.switchUnsent);
    expect(field(0)).not.toBeNull(); // still on the lock screen
  });
});

describe('browser: the Google account on the lock screen and «Выйти» on the main screen', () => {
  const about = (email: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ user: { emailAddress: email } }))));
  afterEach(() => vi.unstubAllGlobals());
  const setup = async (local = memoryLocal()) => {
    about('me@example.com');
    const signIn = vi.fn(() => Promise.resolve());
    const signOut = vi.fn(() => Promise.resolve());
    const engine = fakeEngine();
    engine.downloadRemote.mockResolvedValue(FILE);
    act(() => root.render(<App deps={{ auth: { signIn, cancel: () => {}, signOut, getAccessToken: () => Promise.resolve('tok') }, remote: remoteWith(FILE), vaults: vaults(), local, engine, generate: () => 'x', driveOnly: true }} />));
    act(() => button(strings.signIn).click());
    await flush();
    await flush();
    return { signIn, signOut };
  };
  const signOutButton = () => container.querySelector<HTMLButtonElement>(`button[aria-label="${strings.signOut}"]`);

  it('the lock screen names the account the Drive copy belongs to', async () => {
    await setup();
    expect(text()).toContain('me@example.com');
  });

  it('«Выйти» locks, signs out and the next sign-in asks which account', async () => {
    const { signIn, signOut } = await setup();
    await unlock();
    act(() => signOutButton()!.click());
    await flush();
    await flush();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(button(strings.signIn)).toBeDefined(); // the sign-in screen, not the lock screen
    act(() => button(strings.signIn).click());
    expect(signIn).toHaveBeenLastCalledWith('select_account');
  });

  it('with unsent edits «Выйти» only locks and says why', async () => {
    const local = memoryLocal();
    const { signOut } = await setup(local);
    await unlock();
    await act(async () => { await local.write('unsent-encrypted-copy'); });
    act(() => signOutButton()!.click());
    await flush();
    await flush();
    expect(signOut).not.toHaveBeenCalled();
    expect(text()).toContain(strings.signOutUnsent);
    expect(field(0)).not.toBeNull();
  });
});

describe('lock screen eye', () => {
  it('shows the crossed-out eye while the master password is visible', async () => {
    await start({ remote: remoteWith(FILE), vaults: vaults() });
    const eye = () => container.querySelector<HTMLButtonElement>('button.eye')!;
    const crossed = () => eye().innerHTML.includes('M4 4l16 16');
    expect(crossed()).toBe(false);
    act(() => eye().click());
    expect(eye().getAttribute('aria-label')).toBe(strings.hidePassword);
    expect(crossed()).toBe(true);
    act(() => eye().click());
    expect(crossed()).toBe(false);
  });
});
