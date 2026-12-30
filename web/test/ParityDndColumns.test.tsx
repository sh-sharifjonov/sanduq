// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault, folder } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  const vault = fakeVault(
    [entry({ id: 'a', title: 'A1' }), entry({ id: 'b', title: 'B2' }), entry({ id: 'd', title: 'D4', folderId: 'f1' })],
    [folder('f1', 'Работа'), folder('f3', 'Дом')],
  );
  const onSaved = vi.fn();
  const render = () => act(() => root.render(<MainScreen vault={vault} onLock={() => {}} onSaved={onSaved} generate={() => 'x'} />));
  render();
  return { vault, onSaved, render };
};
const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
const tree = (id: string) => container.querySelector<HTMLElement>(`[role=treeitem][data-fid=${id}]`)!;
const fire = (el: Element, type: string, init: MouseEventInit = {}) => act(() => void el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init })));
const click = (el: Element, init: MouseEventInit = {}) => fire(el, 'click', init);
const head = (k: string) => container.querySelector<HTMLElement>(`[role=columnheader][data-col=${k}]`)!;
const headOrder = () => [...container.querySelectorAll('[role=columnheader]')].map((h) => h.getAttribute('data-col'));
const kcols = () => container.querySelector<HTMLElement>('.kgrid')!.style.getPropertyValue('--kcols');
const top = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=menubar] > button')].find((b) => b.textContent === label)!;
const choose = (menu: string, item: string) => {
  act(() => top(menu).click());
  act(() => [...container.querySelectorAll<HTMLElement>('[role^=menuitem]')].find((i) => i.textContent?.includes(item))!.click());
};
const dragMouse = (el: Element, dx: number) => {
  fire(el, 'mousedown', { clientX: 0 });
  act(() => void window.dispatchEvent(new MouseEvent('mousemove', { clientX: dx })));
  act(() => void window.dispatchEvent(new MouseEvent('mouseup')));
};

describe('drag and drop entries onto a group', () => {
  it('moves one entry and highlights the target while over it', () => {
    const { vault, onSaved } = mount();
    fire(row('a'), 'dragstart');
    fire(tree('f3'), 'dragover');
    expect(tree('f3').getAttribute('data-drop')).toBe('true');
    fire(tree('f3'), 'drop');
    expect(vault.find('a')!.folderId).toBe('f3');
    expect(vault.find('b')!.folderId).toBe('');
    expect(tree('f3').getAttribute('data-drop')).toBeNull();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('moves the whole multi-selection when a selected row is dragged', () => {
    const { vault } = mount();
    click(row('a'));
    click(row('b'), { ctrlKey: true });
    fire(row('b'), 'dragstart');
    fire(tree('f1'), 'drop');
    expect(vault.find('a')!.folderId).toBe('f1');
    expect(vault.find('b')!.folderId).toBe('f1');
  });

  it('dropping on the current group is a no-op; a cancelled drag (dragend) drops nothing', () => {
    const { vault, onSaved } = mount();
    fire(row('d'), 'dragstart');
    fire(tree('f1'), 'drop');
    expect(onSaved).not.toHaveBeenCalled();
    fire(row('a'), 'dragstart');
    fire(tree('f3'), 'dragover');
    fire(row('a'), 'dragend'); // Esc
    expect(tree('f3').getAttribute('data-drop')).toBeNull();
    fire(tree('f3'), 'drop');
    expect(vault.find('a')!.folderId).toBe('');
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('table columns: order, width, reset', () => {
  it('reorders by dragging a header and remembers it', () => {
    const { render } = mount();
    expect(headOrder().slice(-4)).toEqual(['password', 'url', 'notes', 'updatedAt']);
    fire(head('notes'), 'dragstart');
    fire(head('password'), 'drop');
    expect(headOrder().slice(-4)).toEqual(['notes', 'password', 'url', 'updatedAt']);
    expect(JSON.parse(window.localStorage.getItem('sanduq.colorder')!).slice(0, 3)).toEqual(['notes', 'password', 'url']);
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(headOrder().slice(-4)).toEqual(['notes', 'password', 'url', 'updatedAt']);
  });

  it('resizes by the handle (min width kept) and remembers it', () => {
    const { render } = mount();
    dragMouse(head('password').querySelector('.rsz')!, 150);
    expect(kcols()).toContain('250px');
    expect(JSON.parse(window.localStorage.getItem('sanduq.colwidths')!)).toEqual({ password: 250 });
    dragMouse(head('password').querySelector('.rsz')!, -500);
    expect(JSON.parse(window.localStorage.getItem('sanduq.colwidths')!)).toEqual({ password: 40 });
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(kcols()).toContain('40px');
  });

  it('Вид: колонки сбросить restores order, widths and visibility', () => {
    mount();
    fire(head('notes'), 'dragstart');
    fire(head('password'), 'drop');
    dragMouse(head('url').querySelector('.rsz')!, 200);
    choose(strings.menuView, strings.columnItem(strings.colCreated));
    expect(headOrder()).toContain('createdAt');
    choose(strings.menuView, strings.colsReset);
    expect(headOrder().slice(-4)).toEqual(['password', 'url', 'notes', 'updatedAt']);
    expect(headOrder()).not.toContain('createdAt');
    expect(kcols()).not.toContain('300px');
    expect(JSON.parse(window.localStorage.getItem('sanduq.colwidths')!)).toEqual({});
  });
});
