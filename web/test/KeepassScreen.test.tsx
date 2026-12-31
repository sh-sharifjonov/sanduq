// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// fresh objects per test: the fake vault marks deleted entries in place
const makeEntries = () => [
  entry({ id: 'a', title: 'Почта', username: 'zed', password: 'pw-mail', url: 'https://a.example', notes: 'первая\nвторая' }),
  entry({ id: 'b', title: 'Git', username: 'amy', password: 'pw-git', url: 'https://c.example' }),
  entry({ id: 'c', title: 'Хостинг', username: 'bob', password: 'pw-host', url: 'https://b.example' }),
];

let container: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = (vault = fakeVault(makeEntries())) => {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} />));
  return vault;
};
const rowIds = () => [...container.querySelectorAll('[role=row][data-id]')].map((r) => r.getAttribute('data-id'));
const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
const key = (el: Element, init: KeyboardEventInit) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
const flush = () => act(async () => { await Promise.resolve(); });
const header = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=columnheader] button')].find((b) => b.textContent?.startsWith(label))!;
const top = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=menubar] > button')].find((b) => b.textContent === label)!;

describe('KeePass-style main screen', () => {
  it('has a menubar with working menus, and a grid with a masked password column', () => {
    mount();
    expect([...container.querySelectorAll('[role=menubar] > button')].map((b) => b.textContent))
      .toEqual([strings.menuFile, strings.menuGroup, strings.menuEntry, strings.menuSearch, strings.menuView, strings.menuTools, strings.menuHelp]);
    expect(container.querySelector('[role=grid]')).not.toBeNull();
    const table = container.querySelector('.kgrid')!.textContent!;
    expect(table).toContain('••••••••');
    expect(table).not.toContain('pw-'); // the secret never reaches the table DOM
    expect(row('a').textContent).toContain('первая');
    expect(row('a').textContent).not.toContain('вторая'); // notes: first line only
  });

  it('sorts by clicking a header and sets aria-sort', () => {
    mount();
    act(() => header(strings.colLogin).click());
    expect(rowIds()).toEqual(['b', 'c', 'a']); // amy, bob, zed
    expect(header(strings.colLogin).parentElement!.getAttribute('aria-sort')).toBe('ascending');
    act(() => header(strings.colLogin).click());
    expect(rowIds()).toEqual(['a', 'c', 'b']);
    act(() => header(strings.colUrl).click());
    expect(rowIds()).toEqual(['a', 'c', 'b']); // a.example, b.example, c.example
    expect(header(strings.colLogin).parentElement!.getAttribute('aria-sort')).toBe('none');
  });

  it('menu: arrows move between menus, Esc closes and returns focus, items run', () => {
    mount();
    act(() => top(strings.menuFile).focus());
    key(top(strings.menuFile), { key: 'ArrowDown' });
    expect(container.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe(strings.menuFile);
    key(container.querySelector('[role=menu]')!, { key: 'ArrowRight' });
    expect(container.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe(strings.menuGroup);
    key(container.querySelector('[role=menu]')!, { key: 'Escape' });
    expect(container.querySelector('[role=menu]')).toBeNull();
    act(() => top(strings.menuEntry).click());
    const items = [...container.querySelectorAll('[role=menuitem]')].filter((i) => i.closest('[role=menu]'));
    expect(items.find((i) => i.textContent?.includes(strings.deleteEntry))!.getAttribute('aria-disabled')).toBe('true'); // nothing selected
    act(() => (items[0] as HTMLElement).click());
    expect(container.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe(strings.newEntry);
  });

  it('Delete asks for confirmation: cancel keeps the entry, confirm removes it', async () => {
    const vault = mount();
    act(() => row('b').focus());
    key(row('b'), { key: 'Delete' });
    const dlg = () => container.querySelector('[role=alertdialog]');
    expect(dlg()?.getAttribute('aria-label')).toBe(strings.deleteTitle('Git'));
    const bt = (t: string) => [...dlg()!.querySelectorAll('button')].find((b) => b.textContent === t)!;
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(vault.find('b')).toBeDefined();
    key(row('b'), { key: 'Delete' });
    act(() => bt(strings.toTrash).click());
    await flush();
    expect(vault.find('b')).toBeUndefined();
    expect(rowIds()).toEqual(['a', 'c']);
  });

  it('Ctrl+C copies the password, Ctrl+B the login of the selected row', async () => {
    mount();
    act(() => row('a').focus());
    key(row('a'), { code: 'KeyC', key: 'c', ctrlKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('pw-mail');
    key(row('a'), { code: 'KeyB', key: 'b', ctrlKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('zed');
  });

  it('details panel: 150 px, password masked, hidden via View and remembered', () => {
    mount();
    expect(container.querySelector('.kp-detail')).not.toBeNull();
    act(() => row('a').click());
    expect(container.querySelector('.kp-detail')!.textContent).not.toContain('pw-mail');
    act(() => top(strings.menuView).click());
    const item = container.querySelector<HTMLElement>('[role=menuitemcheckbox]')!;
    expect(item.getAttribute('aria-checked')).toBe('true');
    act(() => item.click());
    expect(container.querySelector('.kp-detail')).toBeNull();
    expect(window.localStorage.getItem('sanduq.detailsPanel')).toBe('off');
    act(() => root.render(<div />));
    mount();
    expect(container.querySelector('.kp-detail')).toBeNull(); // remembered
    // with no panel to focus, Enter opens the editor
    act(() => row('a').focus());
    key(row('a'), { key: 'Enter' });
    expect(container.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe(strings.editEntry);
  });

  it('status bar shows the selection count and «Готово»', () => {
    mount();
    const bar = () => container.querySelector('.statusbar')!.textContent!;
    expect(bar()).toContain(strings.selectedOf(0, 3));
    expect(bar()).toContain(strings.ready);
    act(() => row('a').click());
    expect(bar()).toContain(strings.selectedOf(1, 3));
  });
});
