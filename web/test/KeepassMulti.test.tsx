// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault, folder } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 24 * 3600 * 1000;
const makeEntries = () => [
  entry({ id: 'a', title: 'A1', tags: ['work'], updatedAt: Date.now() - 40 * DAY }),
  entry({ id: 'b', title: 'B2', tags: ['work', 'bank'], updatedAt: Date.now() - 10 * DAY }),
  entry({ id: 'c', title: 'C3', updatedAt: Date.now() - 2 * DAY, username: 'cu', password: 'pw', url: 'https://c.example' }),
  entry({ id: 'd', title: 'D4', updatedAt: Date.now() - 1 * DAY, folderId: 'f1' }),
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const mount = () => {
  const vault = fakeVault(makeEntries(), [folder('f1', 'Работа'), { ...folder('f2', 'Дети'), parentId: 'f1' }, folder('f3', 'Дом')]);
  const onSaved = vi.fn();
  const render = () => act(() => root.render(<MainScreen vault={vault} onLock={() => {}} onSaved={onSaved} generate={() => 'x'} />));
  render();
  return { vault, onSaved, render };
};
const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
const click = (el: Element, init: MouseEventInit = {}) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })));
const key = (el: Element, init: KeyboardEventInit) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
const selectedIds = () => [...container.querySelectorAll('[role=row][aria-selected=true]')].map((r) => r.getAttribute('data-id'));
const status = () => container.querySelector('.statusbar')!.textContent ?? '';
const top = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=menubar] > button')].find((b) => b.textContent === label)!;
const menuItem = (label: string) => [...container.querySelectorAll<HTMLElement>('[role^=menuitem]')].filter((i) => i.closest('[role=menu]'))
  .find((i) => i.textContent?.includes(label))!;
const choose = (menu: string, item: string) => { act(() => top(menu).click()); act(() => menuItem(item).click()); };
const dialog = () => container.querySelector('[role=dialog], [role=alertdialog]');
const btn = (el: Element, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!;
const treeitem = (id: string) => container.querySelector<HTMLElement>(`[role=treeitem][data-fid=${id}]`);

describe('multi-select', () => {
  it('Ctrl+click toggles, Shift+click selects a range, status bar and aria-selected follow', () => {
    mount();
    click(row('a'));
    expect(selectedIds()).toEqual(['a']);
    click(row('c'), { ctrlKey: true });
    expect(selectedIds()).toEqual(['a', 'c']);
    expect(status()).toContain(strings.selectedOf(2, 4));
    click(row('a'), { ctrlKey: true });
    expect(selectedIds()).toEqual(['c']);
    click(row('b'));
    click(row('d'), { shiftKey: true });
    expect(selectedIds()).toEqual(['b', 'c', 'd']);
    click(row('a'));
    expect(selectedIds()).toEqual(['a']);
  });

  it('Ctrl+A in the table selects every row; Shift+Arrow extends; Esc clears', () => {
    mount();
    click(row('a'));
    key(row('a'), { key: 'ArrowDown', shiftKey: true });
    expect(selectedIds()).toEqual(['a', 'b']);
    key(row('b'), { key: 'a', code: 'KeyA', ctrlKey: true });
    expect(selectedIds()).toEqual(['a', 'b', 'c', 'd']);
    expect(status()).toContain(strings.selectedOf(4, 4));
    key(row('b'), { key: 'Escape' });
    expect(selectedIds()).toEqual(['b']);
  });

  it('Del on a multi-selection asks once and deletes all', () => {
    const { vault, onSaved } = mount();
    click(row('a'));
    click(row('b'), { ctrlKey: true });
    key(row('b'), { key: 'Delete' });
    expect(dialog()?.getAttribute('aria-label')).toBe(strings.deleteManyTitle(2));
    act(() => btn(dialog()!, strings.delete).click());
    expect(vault.entriesList.map((e) => e.id)).toEqual(['c', 'd']);
    expect(dialog()).toBeNull();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('copy acts on the focused row only', async () => {
    mount();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    click(row('a'));
    click(row('c'), { ctrlKey: true });
    key(row('c'), { key: 'b', code: 'KeyB', ctrlKey: true });
    await act(async () => { await Promise.resolve(); });
    expect(writeText).toHaveBeenCalledWith('cu');
  });
});

describe('Alt+K duplicate', () => {
  it('adds a copy with a new id and the suffix, and selects it', () => {
    const { vault } = mount();
    click(row('c'));
    key(row('c'), { key: 'k', code: 'KeyK', altKey: true });
    const copy = vault.entriesList.find((e) => e.title === `C3${strings.copySuffix}`)!;
    expect(copy.id).not.toBe('c');
    expect(copy).toMatchObject({ username: 'cu', password: 'pw', url: 'https://c.example' });
    expect(selectedIds()).toEqual([copy.id]);
    expect(document.activeElement).toBe(row(copy.id));
  });

  it('is in the Запись menu with its key', () => {
    mount();
    click(row('c'));
    act(() => top(strings.menuEntry).click());
    expect(menuItem(strings.duplicateEntry).getAttribute('aria-keyshortcuts')).toBe('Alt+K');
  });
});

describe('Переместить в…', () => {
  it('moves the whole selection into the picked group', () => {
    const { vault, onSaved } = mount();
    click(row('a'));
    click(row('b'), { ctrlKey: true });
    choose(strings.menuEntry, strings.moveTo);
    expect(dialog()?.getAttribute('aria-label')).toBe(strings.moveTitle(2));
    act(() => btn(dialog()!, 'Дом').click());
    expect(vault.find('a')!.folderId).toBe('f3');
    expect(vault.find('b')!.folderId).toBe('f3');
    expect(vault.find('c')!.folderId).toBe('');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('can move to the top level, and is in the row context menu', () => {
    const { vault } = mount();
    act(() => void row('d').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })));
    act(() => btn(container.querySelector('[role=menu].popup')!, strings.moveTo).click());
    act(() => btn(dialog()!, strings.noGroup).click());
    expect(vault.find('d')!.folderId).toBe('');
  });
});

describe('group tree collapse', () => {
  it('← collapses, → expands, the toggle clicks too, and the state is remembered', () => {
    const { render } = mount();
    expect(treeitem('f2')).not.toBeNull();
    expect(treeitem('f1')!.getAttribute('aria-expanded')).toBe('true');
    act(() => treeitem('f1')!.focus());
    key(treeitem('f1')!, { key: 'ArrowLeft' });
    expect(treeitem('f2')).toBeNull();
    expect(treeitem('f1')!.getAttribute('aria-expanded')).toBe('false');
    expect(JSON.parse(window.localStorage.getItem('sanduq.collapsedGroups')!)).toEqual(['f1']);
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(treeitem('f2')).toBeNull(); // remembered
    act(() => treeitem('f1')!.focus());
    key(treeitem('f1')!, { key: 'ArrowRight' });
    expect(treeitem('f2')).not.toBeNull();
    click(container.querySelector('.twisty')!);
    expect(treeitem('f2')).toBeNull();
  });

  it('← on a child moves focus to the parent; → on an expanded group goes to its first child', () => {
    mount();
    act(() => treeitem('f2')!.focus());
    key(treeitem('f2')!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(treeitem('f1'));
    key(treeitem('f1')!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(treeitem('f2'));
  });
});

describe('Поиск menu', () => {
  it('«По тегу…» picks a tag and filters', () => {
    mount();
    choose(strings.menuSearch, strings.byTag);
    act(() => btn(dialog()!, '#bank (1)').click());
    expect([...container.querySelectorAll('[role=row][data-id]')].map((r) => r.getAttribute('data-id'))).toEqual(['b']);
    expect(dialog()).toBeNull();
  });

  it('«Недавно изменённые» shows the last 30 days, newest first', () => {
    mount();
    choose(strings.menuSearch, strings.recentItem);
    expect([...container.querySelectorAll('[role=row][data-id]')].map((r) => r.getAttribute('data-id'))).toEqual(['d', 'c', 'b']);
  });
});

describe('shortcuts help', () => {
  it('lists Alt+K and Ctrl+A', () => {
    mount();
    choose(strings.menuHelp, strings.shortcutsItem);
    expect(dialog()?.textContent).toContain('Alt+K');
    expect(dialog()?.textContent).toContain('Ctrl+A');
  });
});
