// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault, rotationStubs } from './fakeVault';
import { App } from '../src/App';
import { loadSettings } from '../src/settings';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { SyncController } from '../src/sync/SyncController';
import type { VaultService } from '../src/vault/vaultService';
import { fakeEngine, memoryKv, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
const remote: RemoteVaultStorage = { getInfo: async () => info, download: async () => ({ json: 'file', info }), upload: async () => info };
const vault = fakeVault([]) as unknown as Vault;
const vaults: VaultService = { create: async () => ({ json: 'file', vault }), open: async () => vault, ...rotationStubs };
const deps = (): FlowDeps => ({
  auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote, vaults,
  local: memoryLocal(), engine: fakeEngine(), generate: () => 'x',
});

let container: HTMLDivElement;
let root: Root;
let visibility: 'visible' | 'hidden' = 'visible';
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  window.location.hash = '';
  vi.mocked(vault.lock).mockClear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const text = () => container.textContent ?? '';
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Wall clock jumps without any timer running (a throttled or frozen tab). */
const jump = (ms: number) => vi.setSystemTime(Date.now() + ms);
const setVisibility = (v: 'visible' | 'hidden') => act(() => { visibility = v; document.dispatchEvent(new Event('visibilitychange')); });

async function openVault(settingsKv = memoryKv()) {
  act(() => root.render(<App deps={deps()} settingsKv={settingsKv} />));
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
const locked = () => text().includes(strings.masterPassword) && !text().includes(strings.emptyVaultTitle);

describe('one header row (browser)', () => {
  it('the outer topbar is on the sign-in screen only; the open vault has just its own header row', async () => {
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    expect(container.querySelector('header.topbar')).not.toBeNull();
    act(() => button(strings.signIn).click());
    await settle();
    expect(container.querySelector('header.topbar')).not.toBeNull(); // unlock screen has no header of its own
    const input = container.querySelector('input[type=password]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'correct horse battery');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => button(strings.open).click());
    await settle();
    expect(container.querySelector('header.topbar')).toBeNull();
    expect(container.querySelector('.menurow')).not.toBeNull();
  });
});

describe('auto-lock', () => {
  it('locks after 5 min of inactivity, shows the reason, wipes the key; activity postpones it', async () => {
    await openVault();
    expect(text()).toContain(strings.lockIn(300));
    await advance(4 * 60_000);
    act(() => { document.dispatchEvent(new Event('keydown')); });
    await advance(4 * 60_000);
    expect(locked()).toBe(false);
    await advance(60_000 + 1000);
    expect(locked()).toBe(true);
    expect(text()).toContain(strings.lockedIdle(5));
    expect(vault.lock).toHaveBeenCalledTimes(1);
  });

  it('hidden tab: locks 30 s after hiding even when no timer ran, before secrets are shown again', async () => {
    await openVault();
    setVisibility('hidden');
    jump(31_000); // timers were throttled: nothing fired
    expect(locked()).toBe(false);
    setVisibility('visible');
    await settle();
    expect(locked()).toBe(true);
    expect(text()).toContain(strings.lockedHidden);
    expect(vault.lock).toHaveBeenCalled();
  });

  it('hidden tab: a quick return (under 30 s) keeps the vault open', async () => {
    await openVault();
    setVisibility('hidden');
    jump(10_000);
    setVisibility('visible');
    await advance(1000);
    expect(locked()).toBe(false);
  });

  it('window focus checks the deadline too', async () => {
    await openVault();
    jump(5 * 60_000 + 1000);
    act(() => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(text()).toContain(strings.lockedIdle(5));
  });

  it('pagehide locks synchronously; pageshow(persisted) shows the unlock screen, never the vault', async () => {
    await openVault();
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(text()).not.toContain(strings.emptyVaultTitle);
    const show = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(show, 'persisted', { value: true });
    act(() => { window.dispatchEvent(show); });
    await settle();
    expect(locked()).toBe(true);
    expect(text()).toContain(strings.lockedPagehide);
    expect(vault.lock).toHaveBeenCalled();
  });

  it('uses the configured timeout from settings', async () => {
    const kv = memoryKv();
    kv.data.set('settings', JSON.stringify({ autoLockMin: 1, hiddenLockSec: 0, theme: 'dark' }));
    await openVault(kv);
    expect(document.documentElement.dataset.theme).toBe('dark');
    await advance(61_000);
    expect(text()).toContain(strings.lockedIdle(1));
  });
});

describe('lock flushes pending saves', () => {
  it('SyncController.flush waits for an in-flight local write', async () => {
    let done: () => void = () => {};
    const engine = fakeEngine();
    engine.saveLocal.mockImplementation(() => new Promise<undefined>((r) => (done = () => r(undefined))));
    const c = new SyncController(engine, null);
    c.start(vault, () => {});
    await settle();
    const saved = c.saveLocal();
    let flushed = false;
    void c.flush().then(() => (flushed = true));
    await settle();
    expect(flushed).toBe(false);
    done();
    await saved;
    await settle();
    expect(flushed).toBe(true);
    c.stop();
  });
});

describe('settings page', () => {
  it('persists values (clamped), lists what is supported', async () => {
    const kv = memoryKv();
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={deps()} settingsKv={kv} />));
    await settle();
    expect(text()).toContain(strings.supportedTitle);
    expect(text()).toContain('только пока вкладка открыта');
    const dlg = container.querySelector('[role=dialog]')!;
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    // themed Select: open the list, then click the option
    const pick = (label: string, v: string) => {
      act(() => [...container.querySelectorAll<HTMLElement>('[role=combobox]')].find((s) => s.getAttribute('aria-label') === label)!.click());
      act(() => document.querySelector<HTMLElement>('[role=listbox] [data-value="' + v + '"]')!.click());
    };
    pick(strings.settingsAutoLockShort, '60');
    pick(strings.themeLabel, 'light');
    pick(strings.paletteLabel, 'aurora');
    await settle();
    expect((await loadSettings(kv)).autoLockMin).toBe(5); // a draft until «Сохранить»
    expect(document.documentElement.dataset.theme).toBe('light'); // live preview
    expect(document.documentElement.dataset.palette).toBe('aurora');
    act(() => button(strings.save).click());
    await settle();
    expect(await loadSettings(kv)).toMatchObject({ autoLockMin: 60, theme: 'light', palette: 'aurora' });
  });

  it('× discards the draft and reverts the theme preview', async () => {
    const kv = memoryKv();
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={deps()} settingsKv={kv} />));
    await settle();
    act(() => [...container.querySelectorAll<HTMLElement>('[role=combobox]')].find((s) => s.getAttribute('aria-label') === strings.themeLabel)!.click());
    act(() => document.querySelector<HTMLElement>('[role=listbox] [data-value="dark"]')!.click());
    expect(document.documentElement.dataset.theme).toBe('dark');
    act(() => container.querySelector<HTMLElement>('.sdlg .dlg-x')!.click());
    await settle();
    expect(container.querySelector('[role=dialog]')).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect((await loadSettings(kv)).theme).toBe('system');
  });

  it('Esc and «Сохранить» close the dialog (the route goes back to the vault)', async () => {
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    act(() => void container.querySelector('[role=dialog]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect(container.querySelector('[role=dialog]')).toBeNull();
    expect(window.location.hash).toBe('#/');
    window.location.hash = '#/settings';
    await settle();
    act(() => button(strings.save).click());
    await settle();
    expect(container.querySelector('[role=dialog]')).toBeNull();
  });

  it('ignores garbage in the store', async () => {
    const kv = memoryKv();
    kv.data.set('settings', '{"autoLockMin":-5,"hiddenLockSec":"x","theme":"neon","palette":"neon"}');
    expect(await loadSettings(kv)).toEqual({ autoLockMin: 1, hiddenLockSec: 30, theme: 'system', palette: 'emerald', lockOnMinimize: false, lockOnSleep: true, closeToTray: true, clipboardClearSec: 30, siteIcons: true });
  });
});
