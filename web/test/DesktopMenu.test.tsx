// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import type { DesktopMenuBridge, NativeMenuState } from '../src/main/desktopMenu';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let states: NativeMenuState[];
let command: (id: string) => void;
let off: () => void & ReturnType<typeof vi.fn>;
const bridge: DesktopMenuBridge = {
  setState: (s) => void states.push(s),
  onCommand: (cb) => { command = cb; return off; },
};
const items = (s: NativeMenuState) => Object.fromEntries(s.flatMap((m) => m.items.map((i) => [i.id, i] as const)));
const last = () => items(states.at(-1)!);

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  states = [];
  off = vi.fn() as typeof off;
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete window.sanduqDesktop;
});
const mount = (onLock = () => {}) =>
  act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта', password: 'pw-secret', url: 'https://a.example' })])} onLock={onLock} generate={() => 'x'} />));

describe('native menu bridge', () => {
  it('without sanduqDesktop.menu the page menu bar stays and nothing is sent', () => {
    mount();
    expect(container.querySelector('[role=menubar]')).not.toBeNull();
  });

  it('with it the state (ids and flags only) is sent and the page menu bar is drawn in the title row slot', () => {
    const slot = document.body.appendChild(document.createElement('div'));
    slot.id = 'tb-slot';
    window.sanduqDesktop = { menu: bridge };
    mount();
    expect(slot.querySelector('[role=menubar]')).not.toBeNull(); // hidden title bar: the page draws the menu, the native one only keeps accelerators
    expect(container.querySelector('.menurow')).toBeNull();
    slot.remove();
    const s = states.at(-1)!;
    expect(s.map((m) => m.label)).toEqual([strings.menuFile, strings.menuGroup, strings.menuEntry, strings.menuSearch, strings.menuView, strings.menuTools, strings.menuHelp]);
    const it = items(s);
    expect(it.addEntry).toMatchObject({ enabled: true, accel: 'Ctrl+N' });
    expect(it.copyPassword).toMatchObject({ enabled: false, accelLabel: 'Ctrl+C' }); // no selection yet; not a registered accelerator
    expect(it.copyPassword!.accel).toBeUndefined();
    expect(it.exit).toMatchObject({ enabled: true });
    expect(it.viewDetails!.checked).toBeTypeOf('boolean');
    expect(JSON.stringify(s)).not.toContain('pw-secret');
  });

  it('runs a command by id, ignores unknown or disabled ones, and locks the menu on unmount', () => {
    window.sanduqDesktop = { menu: bridge };
    const onLock = vi.fn();
    mount(onLock);
    act(() => command('nope'));
    act(() => command('copyPassword')); // disabled without a selected entry
    expect(onLock).not.toHaveBeenCalled();
    act(() => command('lock'));
    expect(onLock).toHaveBeenCalledOnce();
    act(() => command('addEntry'));
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    act(() => root.unmount());
    expect(off).toHaveBeenCalled();
    const locked = last();
    expect(locked.addEntry!.enabled).toBe(false);
    expect(locked.lock!.enabled).toBe(false);
    expect(locked.exit!.enabled).toBe(true);
    expect(locked.helpAbout!.enabled).toBe(true);
    root = createRoot(container); // afterEach unmounts again
  });
});
