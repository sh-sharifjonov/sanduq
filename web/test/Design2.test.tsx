// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EntryEditor } from '../src/main/Editor';
import { Titlebar } from '../src/Titlebar';
import { WelcomeLinks } from '../src/Welcome';
import { strings } from '../src/strings';
import { entry } from './fakeVault';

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
  document.head.querySelectorAll('style').forEach((s) => s.remove());
  delete (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop;
});

describe('title bar (hidden OS title bar, native controls on the right)', () => {
  it('reports the row colours and height to main as #rrggbb; nothing is sent in a browser', () => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '.titlebar { background-color: rgb(246, 246, 247); color: rgb(29, 29, 31); }';
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 52 } as DOMRect);
    const setOverlay = vi.fn();
    (window as unknown as { sanduqDesktop: unknown }).sanduqDesktop = { platform: 'win32', chrome: { setOverlay } };
    act(() => root.render(<Titlebar theme="light" />));
    expect(setOverlay).toHaveBeenCalledWith({ color: '#f6f6f7', symbolColor: '#1d1d1f', height: 52 });
    expect(document.getElementById('tb-slot')).not.toBeNull(); // the main screen portals its menu and search here
    expect(document.documentElement.dataset.platform).toBe('win32');
    rect.mockRestore();
  });
});

describe('entry dialog tabs', () => {
  const mount = () => act(() => root.render(
    <EntryEditor entry={entry({ id: 'a', title: 'Почта', notes: 'заметка', folderId: 'f2', createdAt: 1, updatedAt: 2 })} defaultFolderId=""
      folders={[{ id: 'f1', name: 'Работа', depth: 0 }, { id: 'f2', name: 'Разработка', depth: 1 }]} generate={() => 'x'} onSave={() => {}} onClose={() => {}} />));
  const panel = (id: string) => container.querySelector<HTMLElement>(`#panel-${id}`)!;
  const tab = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=tab]')].find((t) => t.textContent === label)!;

  it('Запись shows the main fields, Дополнительно tags and notes, Свойства the read-only data', () => {
    mount();
    expect([...container.querySelectorAll('[role=tab]')].map((t) => t.textContent)).toEqual([strings.tabMain, strings.tabMore, strings.tabProps]);
    expect(panel('main').hidden).toBe(false);
    expect(panel('more').hidden).toBe(true);
    act(() => tab(strings.tabMore).click());
    expect(panel('more').hidden).toBe(false);
    expect(panel('more').textContent).not.toContain('Теги'); // tags removed (ADR 0008, decision 9)
    expect(panel('more').querySelector('textarea')?.value).toBe('заметка');
    act(() => tab(strings.tabProps).click());
    expect(panel('props').textContent).toContain(strings.propId);
    expect(panel('props').textContent).toContain('a'); // the id
    expect(tab(strings.tabProps).getAttribute('aria-selected')).toBe('true');
  });

  it('the header carries the avatar letter and the group path', () => {
    mount();
    expect(container.querySelector('.av-lg')?.textContent).toBe('П');
    expect(container.querySelector('.dlg-sub')?.textContent).toBe('Работа › Разработка');
  });
});

describe('welcome links', () => {
  it('go to the project on GitHub and to the privacy policy, open outside the app and never carry the opener', () => {
    act(() => root.render(<WelcomeLinks />));
    const links = [...container.querySelectorAll('a')];
    expect(links).toHaveLength(3);
    expect(links[2]!.href).toBe('https://sanduq.pages.dev/privacy.html');
    for (const a of links) {
      expect(a.href).toMatch(/^https:\/\/(github\.com\/sh-sharifjonov\/sanduq(\/|$)|sanduq\.pages\.dev\/privacy\.html$)/);
      expect(a.target).toBe('_blank');
      expect(a.rel).toContain('noopener');
    }
  });
});
