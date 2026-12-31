// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { VaultFormatError, WrongPasswordError, type Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault, rotationStubs } from './fakeVault';
import { App } from '../src/App';
import { MainScreen } from '../src/main/MainScreen';
import type { SyncActions } from '../src/main/SyncDialogs';
import type { SyncView } from '../src/main/SyncStatus';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { SyncController } from '../src/sync/SyncController';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { fakeEngine, memoryKv, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SyncController: answers to blocked sync states', () => {
  const vault = {} as Vault;
  const start = async (engine: ReturnType<typeof fakeEngine>, onChanged = () => {}) => {
    const c = new SyncController(engine, null);
    c.start(vault, onChanged);
    await vi.advanceTimersByTimeAsync(0);
    return c;
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('needsPassword: the Drive ciphertext goes to mergeWithPassword with the typed password; success refreshes the UI', async () => {
    const engine = fakeEngine({ status: 'needsPassword', remoteJson: 'CIPHERTEXT' });
    const changed = vi.fn();
    const c = await start(engine, changed);
    expect(c.getSnapshot().indicator).toBe('needsPassword');
    engine.mergeWithPassword.mockResolvedValueOnce({ status: 'uploaded' });
    expect(await c.submitPassword('new password')).toBe('ok');
    expect(engine.mergeWithPassword).toHaveBeenCalledWith(vault, 'CIPHERTEXT', 'new password', expect.anything());
    expect(c.getSnapshot().indicator).toBe('synced');
    expect(changed).toHaveBeenCalledTimes(1);
    c.stop();
  });

  it('wrong password keeps needsPassword and the dialog; differentVault becomes a problem', async () => {
    const engine = fakeEngine({ status: 'needsPassword', remoteJson: 'C' });
    const c = await start(engine);
    engine.mergeWithPassword.mockResolvedValueOnce({ status: 'wrongPassword' });
    const seen: string[] = [];
    const off = c.subscribe(() => seen.push(c.getSnapshot().indicator));
    expect(await c.submitPassword('x')).toBe('wrongPassword');
    off();
    // Never another state in between: the banner would unmount the dialog and its «Неверный мастер-пароль.» would be lost.
    expect(seen.filter((s) => s !== 'needsPassword')).toEqual([]);
    expect(c.getSnapshot().indicator).toBe('needsPassword');
    engine.mergeWithPassword.mockResolvedValueOnce({ status: 'differentVault' });
    expect(await c.submitPassword('y')).toBe('differentVault');
    expect(c.getSnapshot()).toMatchObject({ indicator: 'problem', problem: 'differentVault' });
    c.stop();
  });

  it('remoteMissing: recreateRemote uploads and the state clears', async () => {
    const engine = fakeEngine({ status: 'remoteMissing' });
    const c = await start(engine);
    expect(c.getSnapshot().problem).toBe('remoteMissing');
    engine.recreateRemote.mockResolvedValueOnce({ status: 'uploaded' });
    await c.recreateRemote();
    expect(c.getSnapshot()).toMatchObject({ indicator: 'synced', problem: null });
    c.stop();
  });

  it('openFromDrive: the opened vault is returned, a wrong password is told apart from other failures', async () => {
    const engine = fakeEngine();
    const c = await start(engine);
    const other = {} as Vault;
    engine.openRemote.mockResolvedValueOnce(other);
    expect(await c.openFromDrive('p')).toEqual({ vault: other });
    engine.openRemote.mockRejectedValueOnce(new WrongPasswordError());
    expect(await c.openFromDrive('p')).toBe('wrongPassword');
    engine.openRemote.mockResolvedValueOnce(null);
    expect(await c.openFromDrive('p')).toBe('failed');
    c.stop();
  });
});

describe('SyncController: Argon2 of the dialogs runs through the vault worker service', () => {
  const vault = {} as Vault;
  const opened = {} as Vault;
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const run = async (vaults: VaultService, call: (c: SyncController, engine: ReturnType<typeof fakeEngine>) => Promise<unknown>) => {
    const engine = fakeEngine({ status: 'needsPassword', remoteJson: 'CIPHER' });
    const c = new SyncController(engine, null, Date.now, vaults);
    c.start(vault, () => {});
    await vi.advanceTimersByTimeAsync(0);
    try { return await call(c, engine); } finally { c.stop(); }
  };
  const service = (open: VaultService['open']): VaultService => ({ create: vi.fn(), open, ...rotationStubs });

  it('submitPassword and openFromDrive hand the engine an opener that calls vaults.open (the worker)', async () => {
    const open = vi.fn().mockResolvedValue(opened);
    await run(service(open), async (c, engine) => {
      engine.mergeWithPassword.mockImplementationOnce(async (_v, json, pw, _s, o) => { expect(await o!(json, pw)).toBe(opened); return { status: 'uploaded' }; });
      engine.openRemote.mockImplementationOnce(async (pw, _s, o) => o!('J', pw));
      expect(await c.submitPassword('p1')).toBe('ok');
      expect(await c.openFromDrive('p2')).toEqual({ vault: opened });
    });
    expect(open).toHaveBeenCalledWith('CIPHER', 'p1');
    expect(open).toHaveBeenCalledWith('J', 'p2');
  });

  it('worker errors become the core errors, so the status mapping is the engine one', async () => {
    const open = vi.fn()
      .mockRejectedValueOnce(new VaultOpenError('wrong-password'))
      .mockRejectedValueOnce(new VaultOpenError('format'))
      .mockRejectedValueOnce(new VaultOpenError('failed'));
    await run(service(open), async (c, engine) => {
      let opener!: NonNullable<Parameters<typeof engine.openRemote>[2]>;
      engine.openRemote.mockImplementationOnce(async (_pw, _s, o) => { opener = o!; return null; });
      await c.openFromDrive('x');
      await expect(opener('j', 'p')).rejects.toBeInstanceOf(WrongPasswordError);
      await expect(opener('j', 'p')).rejects.toBeInstanceOf(VaultFormatError);
      await expect(opener('j', 'p')).rejects.toBeInstanceOf(VaultOpenError);
    });
  });

  it('without a service the engine opens the file itself (no opener)', async () => {
    const engine = fakeEngine();
    const c = new SyncController(engine, null);
    c.start(vault, () => {});
    await c.openFromDrive('p');
    expect(engine.openRemote).toHaveBeenCalledWith('p', expect.anything());
    c.stop();
  });
});

describe('sync dialogs', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const flush = () => act(async () => { await Promise.resolve(); });
  const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
  const typePassword = (v: string) => act(() => {
    const el = container.querySelector('[role=dialog] input[type=password]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const actions = (): SyncActions & { [K in keyof SyncActions]: ReturnType<typeof vi.fn> } => ({
    submitPassword: vi.fn().mockResolvedValue('wrongPassword'),
    recreateRemote: vi.fn().mockResolvedValue(undefined),
    overwriteRemote: vi.fn().mockResolvedValue(undefined),
    openFromDrive: vi.fn().mockResolvedValue('ok'),
  });
  const show = (patch: Partial<SyncView['state']>, a: SyncActions) => {
    const sync: SyncView = {
      state: { indicator: 'idle', lastSyncedAt: null, popupBlocked: false, problem: null, ...patch },
      retry: vi.fn(), reconnect: vi.fn(), actions: a,
    };
    act(() => root.render(<MainScreen vault={fakeVault([])} onLock={() => {}} generate={() => 'x'} sync={sync} />));
  };

  it('needsPassword: wrong password shows an error and clears the field; cancel keeps the banner', async () => {
    const a = actions();
    show({ indicator: 'needsPassword', sameVault: true }, a);
    act(() => btn(strings.syncEnterPassword).click());
    typePassword('secret-one');
    act(() => btn(strings.syncPwSubmit).click());
    await flush();
    expect(a.submitPassword).toHaveBeenCalledWith('secret-one');
    expect(container.querySelector('[role=dialog] [role=alert]')?.textContent).toBe(strings.wrongPassword);
    expect((container.querySelector('[role=dialog] input') as HTMLInputElement).value).toBe('');
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(container.querySelector('[role=dialog]')).toBeNull();
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerNeedsPassword);
  });

  it('needsPassword: after a wrong password the cursor is back in the field, but a focus the user moved is kept', async () => {
    const a = actions();
    show({ indicator: 'needsPassword', sameVault: true }, a);
    act(() => btn(strings.syncEnterPassword).click());
    const field = container.querySelector('[role=dialog] input') as HTMLInputElement;
    const attempt = async (meanwhile: () => void) => {
      let answer!: (r: 'wrongPassword') => void;
      a.submitPassword.mockReturnValueOnce(new Promise((r) => { answer = r; }));
      typePassword('secret-one');
      act(() => btn(strings.syncPwSubmit).click());
      act(() => (document.activeElement as HTMLElement).blur()); // a browser blurs a disabled field, jsdom does not
      act(meanwhile);
      await act(async () => answer('wrongPassword'));
    };
    await attempt(() => {});
    expect(document.activeElement).toBe(field);
    const close = [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!;
    await attempt(() => close.focus());
    expect(document.activeElement).toBe(close);
  });

  it('needsPassword hint: the same vault (password changed elsewhere) vs another vault in Drive', () => {
    show({ indicator: 'needsPassword', sameVault: true }, actions());
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerNeedsPassword);
    act(() => btn(strings.syncEnterPassword).click());
    expect(container.querySelector('[role=dialog]')?.textContent).toContain(strings.syncPwSame);
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    show({ indicator: 'needsPassword', sameVault: false }, actions());
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerOtherVaultPassword);
    act(() => btn(strings.syncEnterPassword).click());
    expect(container.querySelector('[role=dialog]')?.textContent).toContain(strings.syncPwOther);
    expect(container.querySelector('[role=dialog]')?.textContent).not.toContain(strings.syncPwSame);
  });

  it('needsPassword: success closes the dialog', async () => {
    const a = actions();
    a.submitPassword.mockResolvedValue('ok');
    show({ indicator: 'needsPassword', sameVault: true }, a);
    act(() => btn(strings.syncEnterPassword).click());
    typePassword('right');
    act(() => btn(strings.syncPwSubmit).click());
    await flush();
    expect(container.querySelector('[role=dialog]')).toBeNull();
  });

  it('remoteMissing: upload only after confirming; cancel does nothing', () => {
    const a = actions();
    show({ indicator: 'problem', problem: 'remoteMissing' }, a);
    act(() => btn(strings.syncUploadToDrive).click());
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(a.recreateRemote).not.toHaveBeenCalled();
    act(() => btn(strings.syncUploadToDrive).click());
    act(() => btn(strings.syncMissingYes).click());
    expect(a.recreateRemote).toHaveBeenCalledTimes(1);
  });

  it('differentVault: warning with the export advice, then the Drive password, nothing replaced before that', async () => {
    const a = actions();
    show({ indicator: 'problem', problem: 'differentVault' }, a);
    act(() => btn(strings.syncChoose).click());
    act(() => btn(strings.syncOpenFromDrive).click());
    expect(container.querySelector('[role=alertdialog]')?.textContent).toContain('Экспорт .sanduq');
    act(() => btn(strings.syncReplaceLocalYes).click());
    expect(a.openFromDrive).not.toHaveBeenCalled();
    typePassword('drive-pass');
    act(() => btn(strings.open).click());
    await flush();
    expect(a.openFromDrive).toHaveBeenCalledWith('drive-pass');
    expect(container.querySelector('[role=dialog]')).toBeNull();
  });

  it('differentVault: overwrite Drive only after confirming; cancel does nothing', () => {
    const a = actions();
    show({ indicator: 'problem', problem: 'differentVault' }, a);
    act(() => btn(strings.syncChoose).click());
    act(() => btn(strings.syncOverwriteDrive).click());
    expect(container.querySelector('[role=alertdialog]')?.textContent).toContain(strings.syncOverwriteWarning);
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(a.overwriteRemote).not.toHaveBeenCalled();
    act(() => btn(strings.syncChoose).click());
    act(() => btn(strings.syncOverwriteDrive).click());
    act(() => btn(strings.syncOverwriteYes).click());
    expect(a.overwriteRemote).toHaveBeenCalledTimes(1);
  });

  it('differentVault: cancel in the confirmation replaces nothing', () => {
    const a = actions();
    show({ indicator: 'problem', problem: 'differentVault' }, a);
    act(() => btn(strings.syncChoose).click());
    act(() => btn(strings.syncOpenFromDrive).click());
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(a.openFromDrive).not.toHaveBeenCalled();
    expect(container.querySelector('[role=alertdialog]')).toBeNull();
  });
});

describe('lock in every tab', () => {
  const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
  const remote: RemoteVaultStorage = { getInfo: async () => info, download: async () => ({ json: 'file', info }), upload: async () => info };
  const vault = fakeVault([]) as unknown as Vault;
  const vaults: VaultService = { create: async () => ({ json: 'file', vault }), open: async () => vault, ...rotationStubs };
  const deps = (): FlowDeps => ({
    auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote, vaults,
    local: memoryLocal(), engine: fakeEngine(), generate: () => 'x',
  });
  // jsdom has no BroadcastChannel: a tiny bus with the same contract (the message reaches the OTHER instances).
  class FakeChannel {
    static all: FakeChannel[] = [];
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor(readonly name: string) { FakeChannel.all.push(this); }
    postMessage(data: unknown) {
      for (const c of FakeChannel.all) if (c !== this && c.name === this.name) c.onmessage?.({ data });
    }
    close() { FakeChannel.all = FakeChannel.all.filter((c) => c !== this); }
  }
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    FakeChannel.all = [];
    window.location.hash = '';
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const text = () => container.textContent ?? '';
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
  async function openVault() {
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    act(() => button(strings.signIn).click());
    await settle();
    const input = container.querySelector('input[type=password]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'correct horse battery');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => button(strings.open).click());
    await settle();
    expect(text()).toContain(strings.emptyVaultTitle);
  }

  it('a lock in another tab locks this one and says why; the message is data-free', async () => {
    await openVault();
    const other = new FakeChannel('sanduq-lock');
    const seen = vi.fn();
    const spy = new FakeChannel('sanduq-lock');
    spy.onmessage = (e) => seen(e.data);
    act(() => other.postMessage('lock'));
    await settle();
    expect(text()).not.toContain(strings.emptyVaultTitle);
    expect(text()).toContain(strings.lockedOtherTab);
    // the original message only: the locked tab does not re-broadcast (no ping-pong between tabs)
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('locking here broadcasts exactly one data-free message', async () => {
    await openVault();
    const spy = new FakeChannel('sanduq-lock');
    const seen = vi.fn();
    spy.onmessage = (e) => seen(e.data);
    act(() => button(strings.lock).click());
    await settle();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith('lock');
  });

  it('lock with an editor holding unsaved changes: the unlock screen says the draft was not saved', async () => {
    await openVault();
    act(() => void document.body.querySelector('.statusbar')?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, altKey: true, code: 'KeyN' })));
    const title = container.querySelector('[role=dialog] input') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(title, 'draft');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const other = new FakeChannel('sanduq-lock');
    act(() => other.postMessage('lock'));
    await settle();
    expect(text()).toContain(strings.lockedOtherTab);
    expect(text()).toContain(strings.lockedDraftLost);
  });

  it('lock with an untouched editor does not warn', async () => {
    await openVault();
    act(() => void document.body.querySelector('.statusbar')?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, altKey: true, code: 'KeyN' })));
    expect(container.querySelector('[role=dialog]')).not.toBeNull();
    act(() => new FakeChannel('sanduq-lock').postMessage('lock'));
    await settle();
    expect(text()).not.toContain(strings.lockedDraftLost);
  });
});
