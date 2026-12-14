// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault, entry, rotationStubs } from './fakeVault';
import { App } from '../src/App';
import { normalize } from '../src/settings';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import type { VaultService } from '../src/vault/vaultService';
import { fakeEngine, memoryKv, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
const remote: RemoteVaultStorage = { getInfo: async () => info, download: async () => ({ json: 'file', info }), upload: async () => info };
const vault = fakeVault([entry({ id: 'a', title: 'Почта', username: 'me@example.com', password: 'pw-mail', url: 'https://mail.example.org' })]) as unknown as Vault;
const vaults: VaultService = { create: async () => ({ json: 'file', vault }), open: async () => vault, ...rotationStubs };
const deps = (): FlowDeps => ({
  auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote, vaults,
  local: memoryLocal(), engine: fakeEngine(), generate: () => 'x',
});

let container: HTMLDivElement;
let root: Root;
let lockCb: ((reason: string) => void) | null;
const secure: Record<string, ReturnType<typeof vi.fn>> = { copy: vi.fn(), clear: vi.fn(), quit: vi.fn(), onLock: vi.fn(), closePending: vi.fn(), closeCancel: vi.fn() };
const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  lockCb = null;
  secure.copy.mockReset().mockResolvedValue(undefined);
  secure.clear.mockReset().mockResolvedValue(undefined);
  secure.quit.mockReset().mockResolvedValue(undefined);
  secure.closePending.mockReset().mockResolvedValue(undefined);
  secure.closeCancel.mockReset().mockResolvedValue(undefined);
  secure.onLock.mockReset().mockImplementation((cb: (reason: string) => void) => { lockCb = cb; return () => { lockCb = null; }; });
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop = { secure };
  window.location.hash = '';
  vi.mocked(vault.lock).mockClear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop;
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? '';
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;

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
  expect(text()).toContain('Почта');
}
const locked = () => text().includes(strings.masterPassword) && !text().includes('Почта');

describe('Electron: clipboard goes through sanduqDesktop.secure', () => {
  it('password, login and url use secure.copy with the kind; navigator.clipboard is not touched', async () => {
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта', username: 'me@example.com', password: 'pw-mail', url: 'https://mail.example.org' })])} onLock={() => {}} generate={() => 'x'} />));
    act(() => container.querySelector<HTMLElement>('[data-id="a"]')!.click());
    await act(async () => { button(strings.copyPassword).click(); });
    await act(async () => { button(strings.copyLogin).click(); });
    expect(secure.copy.mock.calls).toEqual([['pw-mail', 'password', 30], ['me@example.com', 'login', 30]]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('without sanduqDesktop the browser clipboard is used', async () => {
    delete (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop;
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта', username: 'me@example.com', password: 'pw-mail' })])} onLock={() => {}} generate={() => 'x'} />));
    act(() => container.querySelector<HTMLElement>('[data-id="a"]')!.click());
    await act(async () => { button(strings.copyPassword).click(); });
    expect(writeText).toHaveBeenCalledWith('pw-mail');
    expect(secure.copy).not.toHaveBeenCalled();
  });

  it('a refused secure.copy reports the failure', async () => {
    secure.copy.mockRejectedValue(new Error('rejected'));
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта', username: 'me@example.com', password: 'pw-mail' })])} onLock={() => {}} generate={() => 'x'} />));
    act(() => container.querySelector<HTMLElement>('[data-id="a"]')!.click());
    await act(async () => { button(strings.copyPassword).click(); });
    expect(text()).toContain(strings.copyFailed);
  });
});

describe('Electron: lock events from the main process', () => {
  it.each([['screen', strings.lockedScreen], ['sleep', strings.lockedSleep]])('%s locks and shows the reason', async (reason, line) => {
    await openVault();
    act(() => lockCb!(reason));
    await settle();
    expect(locked()).toBe(true);
    expect(text()).toContain(line);
    expect(vault.lock).toHaveBeenCalled();
  });

  it('minimise does nothing by default and locks when the setting is on', async () => {
    await openVault();
    act(() => lockCb!('minimize'));
    await settle();
    expect(locked()).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    const kv = memoryKv();
    kv.data.set('settings', JSON.stringify({ lockOnMinimize: true }));
    await openVault(kv);
    act(() => lockCb!('minimize'));
    await settle();
    expect(locked()).toBe(true);
    expect(text()).toContain(strings.lockedMinimize);
  });

  it('unknown reasons are ignored', async () => {
    await openVault();
    act(() => lockCb!('whatever'));
    await settle();
    expect(locked()).toBe(false);
  });

  it('close with an open vault locks, then asks main to quit', async () => {
    await openVault();
    act(() => lockCb!('close'));
    await settle();
    expect(vault.lock).toHaveBeenCalled();
    expect(secure.quit).toHaveBeenCalled();
  });

  it('close before sign-in quits at once', async () => {
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    act(() => lockCb!('close'));
    expect(secure.quit).toHaveBeenCalled();
  });
});

describe('Electron: close with an unsaved draft', () => {
  const typeTitle = () => {
    act(() => { container.querySelector('.vault-screen')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', altKey: true, bubbles: true, cancelable: true })); });
    const t = [...container.querySelectorAll('[role=dialog] label')].find((l) => l.firstChild?.textContent?.trim() === strings.fieldTitle)!.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(t, 'Черновик');
      t.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('asks first: main is told to wait, the vault stays open; «Остаться» cancels the close', async () => {
    await openVault();
    typeTitle();
    act(() => lockCb!('close'));
    expect(text()).toContain(strings.closeDraftTitle);
    expect(secure.closePending).toHaveBeenCalled();
    expect(vault.lock).not.toHaveBeenCalled();
    act(() => button(strings.closeStay).click());
    await settle();
    expect(secure.closeCancel).toHaveBeenCalled();
    expect(text()).not.toContain(strings.closeDraftTitle);
    expect(secure.quit).not.toHaveBeenCalled();
  });

  it('a lock while asking releases the close in main, so the window button works again', async () => {
    await openVault();
    typeTitle();
    act(() => lockCb!('close'));
    act(() => lockCb!('screen'));
    await settle();
    expect(vault.lock).toHaveBeenCalled();
    expect(secure.closeCancel).toHaveBeenCalled();
    expect(secure.quit).not.toHaveBeenCalled();
  });

  it('«Отменить изменения» locks and quits', async () => {
    await openVault();
    typeTitle();
    act(() => lockCb!('close'));
    const yes = [...container.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent === strings.discard) as HTMLButtonElement;
    act(() => yes.click());
    await settle();
    expect(vault.lock).toHaveBeenCalled();
    expect(secure.quit).toHaveBeenCalled();
  });
});

describe('Electron: clipboard delay and Google session', () => {
  it('the setting reaches secure.copy and the countdown', async () => {
    act(() => root.render(<MainScreen clipboardSec={45} vault={fakeVault([entry({ id: 'a', title: 'Почта', password: 'pw-mail' })])} onLock={() => {}} generate={() => 'x'} />));
    act(() => container.querySelector<HTMLElement>('[data-id="a"]')!.click());
    await act(async () => { button(strings.copyPassword).click(); });
    expect(secure.copy).toHaveBeenCalledWith('pw-mail', 'password', 45);
    expect(text()).toContain('45');
  });

  it('Settings: sign-out calls auth.signOut; the warning shows only when persistent === false', async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    const d = { ...deps(), auth: { signIn: () => Promise.resolve(), cancel: () => {}, signOut, persistent: false } };
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={d} settingsKv={memoryKv()} />));
    await settle();
    expect(text()).toContain(strings.googleNotPersistent);
    await act(async () => { button(strings.settingsSignOutGoogle).click(); });
    expect(signOut).toHaveBeenCalled();
    act(() => root.render(<App deps={{ ...d, auth: { ...d.auth, persistent: true } }} settingsKv={memoryKv()} />));
    expect(text()).not.toContain(strings.googleNotPersistent);
  });

  it('Settings → «Что поддерживается» shows the desktop table for the OS, not the browser one', async () => {
    (window as unknown as { sanduqDesktop: { platform?: string } }).sanduqDesktop.platform = 'linux';
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    expect(text()).toContain(strings.supportedApp);
    expect(text()).toContain('только KDE Klipper и совместимые');
    expect(text()).not.toContain('только пока вкладка открыта'); // browser row
  });

  it('web (no signOut): no Google section; the delay setting is clamped to 10-300', async () => {
    window.location.hash = '#/settings';
    act(() => root.render(<App deps={deps()} settingsKv={memoryKv()} />));
    await settle();
    expect(button(strings.settingsSignOutGoogle)).toBeUndefined();
    expect(normalize({ clipboardClearSec: 5 }).clipboardClearSec).toBe(10);
    expect(normalize({ clipboardClearSec: 999 }).clipboardClearSec).toBe(300);
    expect(normalize({}).clipboardClearSec).toBe(30);
  });

  it('an open vault shows the not-saved notice; signing out in Settings returns sync to the reconnect state', async () => {
    const d = { ...deps(), auth: { signIn: () => Promise.resolve(), cancel: () => {}, signOut: vi.fn().mockResolvedValue(undefined), persistent: false } };
    act(() => root.render(<App deps={d} settingsKv={memoryKv()} />));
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
    expect(text()).toContain(strings.googleNotPersistent);
    act(() => { window.location.hash = '#/settings'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await settle();
    await act(async () => { button(strings.settingsSignOutGoogle).click(); });
    expect(text()).toContain(strings.syncAuth);
  });
});
