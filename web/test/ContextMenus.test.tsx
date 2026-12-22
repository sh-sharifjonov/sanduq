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
});

const mount = () => act(() => root.render(
  <MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта', folderId: 'f1' })], [folder('f1', 'Работа')])} onLock={() => {}} generate={() => 'x'} />));
const rightClick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })));
const menu = () => document.querySelector<HTMLElement>('[role=menu].popup');
const items = () => [...menu()!.querySelectorAll('[role=menuitem]')].map((b) => b.textContent?.trim());
const treeItem = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=treeitem]')].find((n) => n.textContent?.startsWith(label))!;

describe('context menus', () => {
  it('a group: picks it and offers add entry / add subgroup and the group actions', () => {
    mount();
    rightClick(treeItem('Работа'));
    expect(treeItem('Работа').getAttribute('aria-selected')).toBe('true');
    expect(menu()!.getAttribute('aria-label')).toBe(strings.groupMenu);
    expect(items()).toEqual([`${strings.addEntry}…`, strings.addSubgroup, strings.editGroup, strings.moveGroup, strings.deleteGroup]);
    act(() => void [...menu()!.querySelectorAll<HTMLElement>('[role=menuitem]')][1]!.click());
    expect(document.body.textContent).toContain('Работа'); // the new-group dialog names the parent
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
  });
  it('«Все записи» and the empty list area offer only add entry / add group', () => {
    mount();
    rightClick(treeItem(strings.allEntries));
    expect(items()).toEqual([`${strings.addEntry}…`, strings.addGroup]);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    rightClick(container.querySelector('main#entries')!);
    expect(menu()!.getAttribute('aria-label')).toBe(strings.listMenu);
    expect(items()?.length).toBe(2);
  });
  it('a row keeps its own entry menu', () => {
    mount();
    rightClick(container.querySelector('[data-id="a"]')!);
    expect(menu()!.getAttribute('aria-label')).toBe(strings.rowMenu);
  });
  it('opened at the window edge, moves back inside', () => {
    const html = document.documentElement;
    Object.defineProperties(html, { clientWidth: { value: 800, configurable: true }, clientHeight: { value: 600, configurable: true } });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 300));
    try {
      mount();
      act(() => void container.querySelector('[data-id="a"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 790, clientY: 590 })));
      expect([menu()!.style.left, menu()!.style.top]).toEqual(['552px', '292px']);
    } finally {
      rect.mockRestore();
      Reflect.deleteProperty(html, 'clientWidth');
      Reflect.deleteProperty(html, 'clientHeight');
    }
  });
});
