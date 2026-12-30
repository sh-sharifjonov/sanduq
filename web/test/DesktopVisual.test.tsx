// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { DetailLine } from '../src/main/DetailLine';
import { MainScreen } from '../src/main/MainScreen';
import { SyncBanner } from '../src/main/SyncStatus';
import type { NativeMenuState } from '../src/main/desktopMenu';
import { ThemeContext } from '../src/shellContext';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop;
  window.location.hash = '';
});
const setDesktop = (v: unknown) => { (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop = v; };

describe('desktop shell: no web header', () => {
  it('the page header (logo, settings link, theme switch) is absent in Electron and present in a browser', () => {
    act(() => root.render(<App />));
    expect(container.querySelector('.topbar')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    setDesktop({});
    act(() => root.render(<App />));
    expect(container.querySelector('.topbar')).toBeNull();
    expect(container.querySelector('[aria-label="Тема"]')).toBeNull();
  });

  it('settings and theme are reachable from the native menu', () => {
    const states: NativeMenuState[] = [];
    setDesktop({ menu: { setState: (s: NativeMenuState) => states.push(s), onCommand: (cb: (id: string) => void) => { run = cb; return () => {}; } } });
    let run: (id: string) => void = () => {};
    act(() => root.render(<App />));
    act(() => root.render(<ThemeContext.Provider value={{ theme: 'system', palette: 'emerald', setLook: () => {} }}><MainScreen vault={fakeVault([entry({ id: 'a', title: 'A' })])} onLock={() => {}} generate={() => 'x'} /></ThemeContext.Provider>));
    const ids = states.at(-1)!.flatMap((m) => m.items.map((i) => i.id));
    expect(ids).toEqual(expect.arrayContaining(['settings', 'theme:system', 'theme:light', 'theme:dark', 'palette:emerald', 'palette:graphite', 'palette:aurora']));
    act(() => run('settings'));
    expect(window.location.hash).toBe('#/settings');
  });
});

describe('desktop shell: sign-in banner text', () => {
  const sync = (popupBlocked = false) => ({
    state: { indicator: 'authRequired' as const, lastSyncedAt: null, popupBlocked, problem: null },
    retry: vi.fn(), reconnect: vi.fn(),
  });
  it('browser text mentions the browser; Electron gets its own text', () => {
    act(() => root.render(<SyncBanner sync={sync()} />));
    expect(container.textContent).toContain(strings.bannerAuth);
    act(() => root.unmount());
    root = createRoot(container);
    setDesktop({});
    act(() => root.render(<SyncBanner sync={sync(true)} />));
    expect(container.textContent).toContain(strings.bannerAuthDesktop);
    expect(container.textContent).not.toMatch(/браузер/i);
  });
});

describe('details line', () => {
  const clip = { copyLogin: vi.fn(), copyPassword: vi.fn() } as never;
  it('an empty login or password has no copy button', () => {
    act(() => root.render(<DetailLine entry={entry({ id: 'a', title: 'Роутер', password: 'pw' })} path="" clip={clip} onToggleCode={() => {}} />));
    expect(container.querySelector(`[aria-label="${strings.copyLogin}"]`)).toBeNull();
    expect(container.querySelector(`[aria-label="${strings.copyPassword}"]`)).not.toBeNull();
  });
  it('filled fields keep their copy buttons', () => {
    act(() => root.render(<DetailLine entry={entry({ id: 'a', title: 'A', username: 'me', password: 'pw' })} path="" clip={clip} onToggleCode={() => {}} />));
    expect(container.querySelectorAll('.pillbtn')).toHaveLength(2);
  });
});
