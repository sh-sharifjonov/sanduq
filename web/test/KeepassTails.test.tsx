// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { WORDLIST_ATTRIBUTION } from 'sanduq-core/src/passphrase';
import { strings } from '../src/strings';
import { entry, fakeVault, folder } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const makeEntries = () => [
  entry({ id: 'a', title: 'Почта', username: 'zed', password: 'pw-mail', url: 'https://a.example', folderId: 'f1' }),
  entry({ id: 'b', title: 'Git', username: 'amy', password: 'pw-git', url: '' }),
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
  vi.restoreAllMocks();
});

const mount = () => {
  const vault = fakeVault(makeEntries(), [folder('f1', 'Работа')]);
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} />));
  return vault;
};
const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
const cell = (id: string, n: number) => row(id).querySelectorAll<HTMLElement>('[role=gridcell]')[n]!;
const key = (el: Element, init: KeyboardEventInit) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
const flush = () => act(async () => { await Promise.resolve(); });
const top = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=menubar] > button')].find((b) => b.textContent === label)!;
const menuItem = (label: string) => [...container.querySelectorAll<HTMLElement>('[role^=menuitem]')].filter((i) => i.closest('[role=menu]'))
  .find((i) => i.textContent?.includes(label))!;
const choose = (menu: string, item: string) => { act(() => top(menu).click()); act(() => menuItem(item).click()); };
const dialog = () => container.querySelector('[role=dialog], [role=alertdialog]');
const setValue = (el: Element, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const btn = (root: Element, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const dblclick = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
const ctxMenu = () => container.querySelector('[role=menu].popup');

describe('groups (Группа menu)', () => {
  it('adds a group inside the selected one, validates the name, and selects it', () => {
    const vault = mount();
    act(() => (container.querySelector('[role=treeitem][data-fid=f1]') as HTMLElement).click());
    choose(strings.menuGroup, strings.addGroup);
    expect(dialog()?.textContent).toContain(strings.groupParentIn('Работа'));
    const input = dialog()!.querySelector('input')!;
    setValue(input, 'a/b');
    act(() => btn(dialog()!, strings.save).click());
    expect(dialog()?.textContent).toContain(strings.groupNameInvalid); // stays open
    setValue(input, ' Серверы ');
    act(() => btn(dialog()!, strings.save).click());
    expect(dialog()).toBeNull();
    expect(vault.folderTree[0]!.children.map((n) => n.folder.name)).toEqual(['Серверы']); // created inside «Работа»
    expect(container.querySelector('[role=treeitem][aria-selected=true]')?.textContent).toContain('Серверы');
  });

  it('renames with F2 in the tree; the title of the filtered list follows', () => {
    const vault = mount();
    const item = container.querySelector<HTMLElement>('[role=treeitem][data-fid=f1]')!;
    act(() => { item.click(); item.focus(); });
    key(item, { key: 'F2' });
    const input = dialog()!.querySelector('input')!;
    expect(input.value).toBe('Работа');
    setValue(input, 'Офис');
    act(() => btn(dialog()!, strings.save).click());
    expect(vault.folderTree[0]!.folder.name).toBe('Офис');
    expect(container.querySelector('[role=treeitem][data-fid=f1]')!.textContent).toContain('Офис');
  });

  it('delete asks first and says entries are kept; confirm moves them out and leaves the filter', () => {
    const vault = mount();
    act(() => (container.querySelector('[role=treeitem][data-fid=f1]') as HTMLElement).click());
    choose(strings.menuGroup, strings.deleteGroup);
    expect(dialog()!.getAttribute('aria-label')).toBe(strings.deleteGroupTitle('Работа'));
    expect(dialog()!.textContent).toContain(strings.deleteGroupText(1, null));
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(vault.folderTree).toHaveLength(1);
    choose(strings.menuGroup, strings.deleteGroup);
    act(() => btn(dialog()!, strings.delete).click());
    expect(vault.folderTree).toHaveLength(0);
    expect(vault.find('a')).toBeDefined(); // the entry survives
    expect(container.querySelector('[role=treeitem][aria-selected=true]')?.textContent).toContain(strings.allEntries);
  });

  const mountTree = () => {
    const vault = fakeVault(makeEntries(), [folder('f1', 'Работа'), folder('f2', 'Дом'), { ...folder('f3', 'Серверы'), parentId: 'f1' }, folder('deep', 'Глубоко')]);
    act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} />));
    return vault;
  };
  const parentOf = (vault: ReturnType<typeof fakeVault>, id: string) => {
    const walk = (ns: typeof vault.folderTree, p: string): string | undefined => {
      for (const n of ns) { if (n.folder.id === id) return p; const r = walk(n.children, n.folder.id); if (r !== undefined) return r; }
      return undefined;
    };
    return walk(vault.folderTree, '');
  };
  const treeItem = (fid: string) => container.querySelector<HTMLElement>(`[role=treeitem][data-fid="${fid}"]`)!;
  const allItem = () => [...container.querySelectorAll<HTMLElement>('[role=treeitem]')].find((i) => i.textContent?.includes(strings.allEntries))!;
  const drag = (from: HTMLElement, to: HTMLElement) => act(() => {
    for (const [el, type] of [[from, 'dragstart'], [to, 'dragover'], [to, 'drop'], [from, 'dragend']] as const)
      el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
  });

  it('Переместить группу… offers the top level and other groups, not itself or its subgroups', () => {
    const vault = mountTree();
    act(() => treeItem('f1').click());
    choose(strings.menuGroup, strings.moveGroup);
    expect(dialog()!.getAttribute('aria-label')).toBe(strings.moveGroupTitle('Работа'));
    const labels = [...dialog()!.querySelectorAll('.pick-list button')].map((b) => b.textContent);
    expect(labels).toEqual([strings.topLevel, 'Дом', 'Глубоко']);
    act(() => btn(dialog()!, 'Дом').click());
    expect(dialog()).toBeNull();
    expect(parentOf(vault, 'f1')).toBe('f2');
    expect(parentOf(vault, 'f3')).toBe('f1'); // the subtree moves along
  });

  it('a group dragged onto a group nests there; onto «Все записи» goes to the top level', () => {
    const vault = mountTree();
    drag(treeItem('f2'), treeItem('f1'));
    expect(parentOf(vault, 'f2')).toBe('f1');
    drag(treeItem('f2'), allItem());
    expect(parentOf(vault, 'f2')).toBe('');
    drag(treeItem('f1'), treeItem('f1')); // onto itself: nothing happens
    expect(parentOf(vault, 'f1')).toBe('');
  });

  it('a move the core refuses leaves the tree as it was and says why', () => {
    const vault = mountTree();
    drag(treeItem('f2'), treeItem('deep'));
    expect(parentOf(vault, 'f2')).toBe('');
    expect(container.querySelector('[role=alert]')?.textContent).toContain(strings.moveGroupDenied);
  });

  it('edit/delete are disabled with no group selected; Alt+Shift+N opens the add dialog', () => {
    mount();
    act(() => top(strings.menuGroup).click());
    expect(menuItem(strings.editGroup).getAttribute('aria-disabled')).toBe('true');
    expect(menuItem(strings.deleteGroup).getAttribute('aria-disabled')).toBe('true');
    expect(menuItem(strings.moveGroup).getAttribute('aria-disabled')).toBe('true');
    act(() => top(strings.menuGroup).click()); // close
    key(row('a'), { code: 'KeyN', key: 'N', altKey: true, shiftKey: true });
    expect(dialog()?.getAttribute('aria-label')).toBe(strings.addGroup.replace('…', ''));
  });

  it('the tree has tree/treeitem roles and arrows move focus', () => {
    mount();
    const tree = container.querySelector('[role=tree]')!;
    const items = [...tree.querySelectorAll<HTMLElement>('[role=treeitem]')];
    expect(items.map((i) => i.getAttribute('aria-level'))).toEqual(['1', '1', '1', '1', '1', '1']); // all, recent, favourites, the 2FA codes, the group, the trash
    act(() => items[0]!.focus());
    key(items[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    key(items[1]!, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
  });
});

describe('Поиск and Справка menus', () => {
  it('«Найти…» focuses the quick search; «Все записи» resets the filter', () => {
    mount();
    choose(strings.menuSearch, strings.findEntries);
    expect(document.activeElement).toBe(container.querySelector('input[type=search]'));
    act(() => (container.querySelector('[role=treeitem][data-fid=f1]') as HTMLElement).click());
    choose(strings.menuSearch, strings.allEntriesItem);
    expect(container.querySelector('[role=treeitem][aria-selected=true]')?.textContent).toContain(strings.allEntries);
  });

  it('shortcuts list and About (build version, link to the project repo only)', () => {
    mount();
    choose(strings.menuHelp, strings.shortcutsItem);
    expect(dialog()!.textContent).toContain('Alt+Shift+N');
    act(() => btn(dialog()!, strings.close).click());
    choose(strings.menuHelp, strings.aboutItem);
    expect(dialog()!.textContent).toMatch(/Sanduq \d+\.\d+\.\d+/);
    expect(dialog()!.textContent).toContain(WORDLIST_ATTRIBUTION); // CC BY 3.0
    const links = [...dialog()!.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://github.com/sh-sharifjonov/sanduq']);
    expect(links[0]!.getAttribute('rel')).toContain('noopener');
    expect(dialog()!.textContent).not.toContain(strings.aboutBuildHash); // dev: no build-hash.js
  });

  it('About shows the build hash on the site, not in Desktop', () => {
    const w = window as unknown as { sanduqBuildHash?: string; sanduqDesktop?: { platform: string } };
    w.sanduqBuildHash = 'ab'.repeat(32);
    try {
      mount();
      choose(strings.menuHelp, strings.aboutItem);
      expect(dialog()!.querySelector('.build-hash')!.textContent).toBe('ab'.repeat(32));
      act(() => btn(dialog()!, strings.close).click());
      w.sanduqDesktop = { platform: 'linux' };
      choose(strings.menuHelp, strings.aboutItem);
      expect(dialog()!.querySelector('.build-hash')).toBeNull();
    } finally {
      delete w.sanduqBuildHash;
      delete w.sanduqDesktop;
    }
  });
});

describe('«Добавить запись» without templates', () => {
  it('one button, no ▼ menu; it opens an empty editor', () => {
    mount();
    const split = container.querySelector('.split')!;
    expect(split.querySelectorAll('button')).toHaveLength(1);
    expect(split.querySelector('[aria-haspopup]')).toBeNull();
    act(() => split.querySelector<HTMLElement>('button')!.click());
    const d = dialog()!;
    expect(d.getAttribute('aria-label')).toBe(strings.newEntry);
    expect((d.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
  });
});

describe('columns (Вид → Колонки)', () => {
  const headers = () => [...container.querySelectorAll('[role=columnheader]')].map((h) => h.textContent?.replace(/ [▲▼]$/, ''));

  it('default set, toggling adds/removes a column and is remembered; the password column stays masked', () => {
    mount();
    expect(headers()).toEqual([strings.colTitle, strings.colLogin, strings.colPassword, strings.colUrl, strings.colNotes, strings.colChanged]);
    act(() => top(strings.menuView).click());
    expect(menuItem(strings.columnItem(strings.colCreated)).getAttribute('aria-checked')).toBe('false');
    act(() => menuItem(strings.columnItem(strings.colCreated)).click());
    act(() => top(strings.menuView).click());
    act(() => menuItem(strings.columnItem(strings.colUrl)).click());
    expect(headers()).toEqual([strings.colTitle, strings.colLogin, strings.colPassword, strings.colNotes, strings.colCreated, strings.colChanged]);
    expect(JSON.parse(window.localStorage.getItem('sanduq.columns')!)).toEqual(['password', 'notes', 'createdAt', 'updatedAt']);
    expect(container.querySelector('.kgrid')!.textContent).not.toContain('pw-');
    act(() => root.render(<div />));
    mount();
    expect(headers()).toContain(strings.colCreated); // remembered
    expect(headers()).not.toContain(strings.colUrl);
  });

  it('survives a corrupt stored value', () => {
    window.localStorage.setItem('sanduq.columns', '{oops');
    mount();
    expect(headers()).toContain(strings.colPassword);
  });
});

describe('double click and row context menu', () => {
  it('login / password / URL cells copy their value; the title cell copies the password and does not open the editor', async () => {
    mount();
    dblclick(cell('a', 1));
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('zed');
    dblclick(cell('a', 2));
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('pw-mail');
    dblclick(cell('a', 3));
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('https://a.example');
    expect(dialog()).toBeNull();
    writeText.mockClear();
    dblclick(cell('a', 0));
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('pw-mail');
    expect(dialog()).toBeNull();
  });

  it('right click opens the row menu with the Edit-menu actions; an action runs and focus returns to the row', async () => {
    mount();
    act(() => void row('a').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 })));
    expect(ctxMenu()).not.toBeNull();
    const names = [...ctxMenu()!.querySelectorAll('[role=menuitem]')].map((i) => i.textContent);
    for (const s of [strings.copyLogin, strings.copyPassword, strings.copyUrl, strings.openSite, strings.deleteEntry])
      expect(names.some((n) => n?.includes(s))).toBe(true);
    act(() => [...ctxMenu()!.querySelectorAll<HTMLElement>('[role=menuitem]')].find((i) => i.textContent?.includes(strings.copyLogin))!.click());
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('zed');
    expect(ctxMenu()).toBeNull();
  });

  it('Shift+F10 opens the menu, arrows move, Esc closes; URL items are disabled for an entry without URL', () => {
    mount();
    act(() => row('b').focus());
    key(row('b'), { key: 'F10', shiftKey: true });
    const items = () => [...ctxMenu()!.querySelectorAll<HTMLElement>('[role=menuitem]')];
    expect(document.activeElement).toBe(items()[0]);
    key(items()[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[1]);
    expect(items().find((i) => i.textContent?.includes(strings.copyUrl))!.getAttribute('aria-disabled')).toBe('true');
    key(items()[1]!, { key: 'Escape' });
    expect(ctxMenu()).toBeNull();
    expect(document.activeElement).toBe(row('b'));
  });

  it('Ctrl+Shift+U copies the URL', async () => {
    mount();
    act(() => row('a').focus());
    key(row('a'), { code: 'KeyU', key: 'U', ctrlKey: true, shiftKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('https://a.example');
  });
});

describe('details panel separator', () => {
  const sep = () => container.querySelector<HTMLElement>('[role=separator]')!;
  const panel = () => container.querySelector<HTMLElement>('.kp-detail')!;

  it('keyboard resizes within 80 px … 50% and the height is remembered', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 600, bottom: 700, top: 100 } as DOMRect);
    mount();
    expect(sep().getAttribute('aria-valuenow')).toBe('210');
    expect(sep().getAttribute('aria-valuemin')).toBe('80');
    expect(sep().getAttribute('aria-valuemax')).toBe('300');
    key(sep(), { key: 'ArrowUp' });
    expect(sep().getAttribute('aria-valuenow')).toBe('226');
    expect(panel().style.height).toBe('226px');
    key(sep(), { key: 'End' });
    expect(sep().getAttribute('aria-valuenow')).toBe('300');
    key(sep(), { key: 'ArrowUp' });
    expect(sep().getAttribute('aria-valuenow')).toBe('300');
    key(sep(), { key: 'Home' });
    key(sep(), { key: 'ArrowDown' });
    expect(sep().getAttribute('aria-valuenow')).toBe('80');
    expect(window.localStorage.getItem('sanduq.detailsHeight')).toBe('80');
    act(() => root.render(<div />));
    mount();
    expect(sep().getAttribute('aria-valuenow')).toBe('80');
  });

  it('dragging with the mouse sets the height from the pointer, clamped', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 600, bottom: 700, top: 100 } as DOMRect);
    mount();
    act(() => void sep().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientY: 550 })));
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientY: 520 })));
    expect(sep().getAttribute('aria-valuenow')).toBe('180');
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientY: 0 })));
    expect(sep().getAttribute('aria-valuenow')).toBe('300');
    act(() => void window.dispatchEvent(new MouseEvent('pointerup')));
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientY: 650 })));
    expect(sep().getAttribute('aria-valuenow')).toBe('300'); // released: no longer follows
  });

  it('is gone with the panel', () => {
    mount();
    act(() => top(strings.menuView).click());
    act(() => menuItem(strings.detailsPanel).click());
    expect(container.querySelector('[role=separator]')).toBeNull();
  });
});

describe('other keys', () => {
  it('Alt+M moves focus into the menu bar', () => {
    mount();
    key(row('a'), { code: 'KeyM', key: 'm', altKey: true });
    expect(document.activeElement).toBe(top(strings.menuFile));
  });
});
