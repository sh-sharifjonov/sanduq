// @vitest-environment jsdom
// The popup side of the icon in login fields (ADR 0015): the settings screen and the first half second after a click on a page.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VaultService } from '../src/vault/vaultService';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const entry = { id: '1', title: 'X', username: 'me', password: 'pw', url: 'https://x.test', totp: '' };
const { fillTab } = vi.hoisted(() => ({ fillTab: vi.fn(async (..._: unknown[]) => false) }));
vi.mock('../extension/fill', async (original) => ({ ...await original<object>(), fillTab }));
vi.mock('../extension/store', () => ({
  DEFAULT_LOCK_MIN: 15, openVault: async () => ({ entriesList: [entry], search: () => [] }), signOut: vi.fn(), lock: vi.fn(), unlock: vi.fn(),
  local: { get: async () => ({ json: '{}', sync: { lastSyncedAt: new Date().toISOString() } }) }, session: { get: async () => ({ key: [1] }) },
}));

const event = () => ({ addListener: vi.fn(), removeListener: vi.fn() });
let granted: string[];
let request: ReturnType<typeof vi.fn>;
let remove: ReturnType<typeof vi.fn>;
let root: Root;
let box: HTMLElement;
const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text)!;
const press = (text: string) => act(async () => button(text).click());
const tab = { id: 7, url: 'https://x.test/login', status: 'complete' };

async function open(search: string) {
  window.history.replaceState(null, '', `/popup.html${search}`);
  const { Popup } = await import('../extension/Popup');
  await act(async () => root.render(<Popup vaults={{} as VaultService} />));
}
beforeEach(() => {
  granted = [];
  fillTab.mockClear();
  request = vi.fn(async () => true);
  remove = vi.fn(async () => true);
  Object.assign(globalThis, { chrome: {
    storage: { onChanged: event() }, commands: { getAll: async () => [] }, runtime: { sendMessage: async () => 'ok' },
    tabs: { query: async () => [tab], get: vi.fn(async () => tab) },
    permissions: { getAll: async () => ({ origins: ['https://sanduq.pages.dev/*', ...granted] }), request, remove, onAdded: event(), onRemoved: event() },
  } });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.restoreAllMocks(); });

describe('settings', () => {
  it('off by default; one site is asked for by its exact address', async () => {
    await open('');
    await press('Значок в полях входа');
    expect(box.textContent).toContain('Сейчас значок выключен везде.');
    expect(request).not.toHaveBeenCalled();
    await press('Включить на x.test');
    expect(request).toHaveBeenCalledExactlyOnceWith({ origins: ['https://x.test/*'] });
  });
  it('all sites: a separate choice with a warning, https only', async () => {
    await open('');
    await press('Значок в полях входа');
    await press('Включить на всех сайтах…');
    expect(request).not.toHaveBeenCalled();
    expect(box.querySelector('[role=alertdialog]')!.textContent).toContain('узнать, что у вас стоит Sanduq');
    await press('Включить');
    expect(request).toHaveBeenCalledExactlyOnceWith({ origins: ['https://*/*'] });
  });
  it('lists the granted sites, not ours, and takes one or all back', async () => {
    granted = ['https://x.test/*', 'https://*/*'];
    await open('');
    await press('Значок в полях входа');
    expect([...box.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['https://x.test', 'Все сайты https']);
    await press('Выключить: https://x.test');
    expect(remove).toHaveBeenLastCalledWith({ origins: ['https://x.test/*'] });
    await press('Выключить везде');
    expect(remove).toHaveBeenLastCalledWith({ origins: granted });
  });
});

describe('opened from the icon', () => {
  const pick = () => act(async () => box.querySelector<HTMLButtonElement>('.entry')!.click());
  it('a click in the first half second, or right after the window gets the focus, fills nothing; later it goes to that document', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    await open('?tab=7&doc=DOC');
    now.mockReturnValue(1400);
    await pick();
    expect(fillTab).not.toHaveBeenCalled();
    expect(box.querySelector('[role=status]')!.textContent).toBe('Проверьте адрес сайта и нажмите ещё раз.');
    now.mockReturnValue(5000);
    act(() => void window.dispatchEvent(new Event('focus')));
    await pick();
    expect(fillTab).not.toHaveBeenCalled();
    now.mockReturnValue(5600);
    await pick();
    expect(fillTab).toHaveBeenCalledExactlyOnceWith(7, 'https://x.test', entry, 'DOC');
  });
  it('opened from the toolbar: fills at once, as before', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    await open('');
    await pick();
    expect(fillTab).toHaveBeenCalledExactlyOnceWith(7, 'https://x.test', entry, undefined);
  });
});
