// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { passwordHealth } from '../src/main/health';
import { FAVORITES_KEY, parseFavorites, toggleFavorite } from '../src/favorites';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STRONG = 'Zq7!kR2#mWv9$Lp4xT';
const STRONG2 = 'Hn3@bY8%cQd5&Fs1jU';
const entries = () => [
  entry({ id: 'a', title: 'Почта', password: STRONG }),
  entry({ id: 'b', title: 'Git', password: 'abc123' }), // weak
  entry({ id: 'c', title: 'Банк', password: STRONG2 }),
  entry({ id: 'd', title: 'Форум', password: STRONG2 }), // reused with c
  entry({ id: 'e', title: 'Заметка', password: '' }), // no password: not counted
];

describe('passwordHealth', () => {
  it('counts weak and exactly-equal passwords, skips empty ones', () => {
    const h = passwordHealth(entries());
    expect(h.weak).toEqual(['b']);
    expect(h.reused.sort()).toEqual(['c', 'd']);
    expect(h.score).toBe(25); // 4 entries with a password, only «a» is neither weak nor reused
  });
  it('is 100 with no passwords and does not treat near-equal passwords as reused', () => {
    expect(passwordHealth([entry({ id: 'x', title: 'x', password: '' })]).score).toBe(100);
    expect(passwordHealth([entry({ id: 'x', title: 'x', password: STRONG }), entry({ id: 'y', title: 'y', password: STRONG + ' ' })]).reused).toEqual([]);
  });
});

describe('favorites storage', () => {
  it('toggles ids without mutating the input', () => {
    const a = new Set(['1']);
    expect([...toggleFavorite(a, '2')]).toEqual(['1', '2']);
    expect([...toggleFavorite(a, '1')]).toEqual([]);
    expect([...a]).toEqual(['1']);
  });
  it('a corrupt or foreign value gives an empty set; only non-empty strings are kept', () => {
    for (const raw of [null, '', '{oops', '{"a":1}', '42', 'null']) expect(parseFavorites(raw).size).toBe(0);
    expect([...parseFavorites('["a", 1, null, "", "b"]')]).toEqual(['a', 'b']);
  });
});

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
const mount = () => act(() => root.render(<MainScreen vault={fakeVault(entries(), [])} onLock={() => {}} generate={() => 'x'} />));
const ids = () => [...container.querySelectorAll<HTMLElement>('.kgrid [data-id]')].map((r) => r.dataset.id);
const chip = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('.vc-chips button')].find((b) => (b.textContent || b.getAttribute('aria-label'))?.startsWith(label))!; // the reset is an icon button with an aria-label
const click = (el: Element) => act(() => void (el as HTMLElement).click());

describe('password health card', () => {
  it('shows the counts, filters the list on a click and clears it', () => {
    mount();
    expect(container.querySelector('.vc-row')!.textContent).toContain('25%');
    expect(chip(strings.healthWeak).textContent).toBe(`${strings.healthWeak} · 1`);
    expect(chip(strings.healthReused).textContent).toBe(`${strings.healthReused} · 2`);
    click(chip(strings.healthReused));
    expect(ids().sort()).toEqual(['c', 'd']);
    expect(chip(strings.healthReused).getAttribute('aria-pressed')).toBe('true');
    click(chip(strings.healthWeak));
    expect(ids()).toEqual(['b']);
    click(chip(strings.healthClear));
    expect(ids().length).toBe(5);
    click(chip(strings.healthWeak));
    click(chip(strings.healthWeak)); // pressing the active chip again also clears
    expect(ids().length).toBe(5);
  });
  it('never puts a password into the DOM', () => {
    mount();
    expect(container.innerHTML).not.toContain(STRONG);
    expect(container.innerHTML).not.toContain('abc123');
  });
});

describe('favorites', () => {
  const star = () => container.querySelector<HTMLButtonElement>('.kd-head .starbtn')!;
  const node = () => [...container.querySelectorAll<HTMLElement>('[role=treeitem]')].find((n) => n.textContent?.startsWith(strings.favoritesItem))!;
  it('toggles from the detail panel, lists in «Избранное» and keeps only ids in localStorage', () => {
    mount();
    expect(node().querySelector('.n')!.textContent).toBe('0');
    click(container.querySelector('[data-id="c"]')!);
    expect(star().getAttribute('aria-pressed')).toBe('false');
    click(star());
    expect(star().getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_KEY)!)).toEqual(['c']);
    expect(node().querySelector('.n')!.textContent).toBe('1');
    expect(container.querySelector('[data-id="c"] .fav-mark')).not.toBeNull();
    click(node());
    expect(ids()).toEqual(['c']);
    click(container.querySelector('[data-id="c"]')!); // choosing a section drops the selection
    click(star());
    expect(ids()).toEqual([]);
    expect(container.querySelector('.empty-state h2')!.textContent).toBe(strings.emptyFavorites);
    expect(window.localStorage.getItem(FAVORITES_KEY)).toBe('[]');
  });
  it('reads the stored ids on start and ignores a corrupt value', () => {
    window.localStorage.setItem(FAVORITES_KEY, '["a","zzz"]');
    mount();
    expect(node().querySelector('.n')!.textContent).toBe('1'); // the stale id is not counted
    act(() => root.unmount());
    root = createRoot(container);
    window.localStorage.setItem(FAVORITES_KEY, '{oops');
    mount();
    expect(node().querySelector('.n')!.textContent).toBe('0');
  });
});

describe('selection', () => {
  it('a click on the empty area below the rows clears it; a click on a header does not', () => {
    mount();
    click(container.querySelector('[data-id="b"]')!);
    expect(container.querySelector('.kp-detail h2')!.textContent).toBe('Git');
    click(container.querySelector('.khead')!);
    expect(container.querySelector('.kp-detail h2')!.textContent).toBe('Git');
    click(container.querySelector('main.list')!);
    expect(container.querySelector('.kp-detail')!.textContent).toBe(strings.selectEntry);
  });
  it.each(['.sidebar', '.vault-card', '.toolbar', '.statusbar', 'input.search', '[role=treeitem]'])('a click on %s clears it', (at) => {
    mount();
    click(container.querySelector('[data-id="b"]')!);
    click(container.querySelector(at)!);
    expect(container.querySelector('.krow[aria-selected=true]')).toBeNull();
  });
  it.each(['.kp-detail', '.toolbar .ibtn:not(:disabled)', '[role=menubar] > button'])('a click on %s keeps it', (at) => {
    mount();
    click(container.querySelector('[data-id="b"]')!);
    click(container.querySelector(at)!);
    expect(container.querySelector('[data-id="b"]')!.getAttribute('aria-selected')).toBe('true');
  });
  it('a resize that ends over an empty spot keeps it', () => {
    mount();
    click(container.querySelector('[data-id="b"]')!);
    act(() => void container.querySelector('.kp-sep')!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    click(container.querySelector('.kp-main')!);
    expect(container.querySelector('[data-id="b"]')!.getAttribute('aria-selected')).toBe('true');
  });
});

describe('detail pills', () => {
  it('the copy icon turns into a tick only after a successful copy, and back', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'p', title: 'Сайт', username: 'amy' })], [])} onLock={() => {}} generate={() => 'x'} />));
    click(container.querySelector('[data-id="p"]')!);
    const pill = container.querySelector<HTMLButtonElement>(`.kp-detail button[aria-label="${strings.copyLogin}"]`)!;
    await act(async () => void pill.click());
    expect(pill.querySelector('.copied')).toBeNull();
    await act(async () => void pill.click());
    expect(pill.querySelector('.copied')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1300));
    expect(pill.querySelector('.copied')).toBeNull();
    vi.useRealTimers();
  });
  const pw = 'Zq7!kR2#mWv9$Lp4xT';
  it('a click anywhere on the pill copies; the eye toggles without copying; the value is never in an attribute', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'p', title: 'Сайт', username: 'amy', password: pw, url: 'https://a.example' })], [])} onLock={() => {}} generate={() => 'x'} />));
    click(container.querySelector('[data-id="p"]')!);
    const d = container.querySelector('.kp-detail')!;
    const pill = d.querySelector<HTMLButtonElement>(`button.pillbtn[aria-label="${strings.copyPassword}"]`)!;
    expect(pill.querySelector('button, a')).toBeNull(); // no control nested in the pill button
    const eye = d.querySelector<HTMLButtonElement>(`button[aria-label="${strings.showPassword}"]`)!;
    expect(eye.closest('.pillbtn')).toBeNull();
    await act(async () => void eye.click());
    expect(writeText).not.toHaveBeenCalled();
    expect(d.querySelector('[data-testid=password]')!.textContent).toBe(pw);
    expect(container.innerHTML.split(pw).length - 1).toBe(1); // only the revealed text, no attribute
    await act(async () => void pill.click());
    expect(writeText).toHaveBeenCalled();
    writeText.mockClear();
    await act(async () => void d.querySelector<HTMLButtonElement>(`button.pillbtn[aria-label="${strings.copyLogin}"]`)!.click());
    expect(writeText).toHaveBeenCalledWith('amy');
    writeText.mockClear();
    // the site pill OPENS the url (a link); the plain copy button next to the arrow copies and sits outside the link
    const open = d.querySelector<HTMLAnchorElement>(`a.pillbtn[aria-label="${strings.openSite}"]`)!;
    expect(open.getAttribute('href')).toBe('https://a.example/');
    expect(open.getAttribute('rel')).toContain('noopener');
    const copy = d.querySelector<HTMLButtonElement>(`button[aria-label="${strings.copySite}"]`)!;
    expect(copy.closest('a')).toBeNull();
    expect(open.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(open.lastElementChild!.className).toBe('go'); // the arrow ends the link, copying comes after it
    await act(async () => void copy.click());
    expect(writeText).toHaveBeenCalledWith('https://a.example');
  });
});
