// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { safeUrl } from '../src/main/useClipboard';
import { strings } from '../src/strings';
import { entry, fakeVault, folder } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entries = [
  entry({ id: 'a', title: 'Почта', username: 'me@example.com', password: 'pw-mail', url: 'https://mail.example.org', folderId: 'f1' }),
  entry({ id: 'b', title: 'Git', username: 'dev', password: 'pw-git', url: 'javascript:alert(1)', folderId: 'f2' }),
  entry({ id: 'c', title: 'Хостинг', username: 'ops', password: 'pw-host' }),
];
const folders = [folder('f1', 'Личное'), folder('f2', 'Работа')];

let container: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const text = () => container.textContent ?? '';
const flush = () => act(async () => { await Promise.resolve(); });
const rowIds = () => [...container.querySelectorAll('[role=row][data-id]')].map((r) => r.getAttribute('data-id'));
const byLabel = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!;
const nav = (name: string) => [...container.querySelectorAll('nav button')].find((b) => b.textContent?.startsWith(name))!;
function mount(vault = fakeVault(entries, folders), onLock = () => {}) {
  act(() => root.render(<MainScreen vault={vault} onLock={onLock} generate={() => "x"} />));
  return vault;
}
function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const key = (el: Element, init: KeyboardEventInit) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!;

describe('main screen: filtering', () => {
  it('lists all entries with counts, then filters by search and folder; no tag chips', () => {
    mount();
    expect(rowIds()).toEqual(['a', 'c', 'b']); // Почта, Хостинг, Git (ru collation)
    expect(nav(strings.allEntries).textContent).toContain('3');
    expect(container.querySelector('.chip')).toBeNull(); // tags removed (ADR 0008, decision 9)
    act(() => (nav('Личное') as HTMLElement).click());
    expect(rowIds()).toEqual(['a']);
    type(byLabel(strings.searchLabel) as HTMLInputElement, 'dev');
    expect(rowIds()).toEqual(['b']); // search ignores the folder filter
  });

  it('empty states: no results (with clear), empty folder, empty vault', () => {
    mount();
    type(byLabel(strings.searchLabel) as HTMLInputElement, 'zzz');
    expect(text()).toContain(strings.noResultsTitle('zzz'));
    act(() => btn(strings.clearSearch).click());
    expect(rowIds()).toHaveLength(3);
    act(() => root.render(<MainScreen vault={fakeVault([], folders)} onLock={() => {}} generate={() => "x"} />));
    expect(text()).toContain(strings.emptyVaultTitle);
    act(() => root.render(<MainScreen vault={fakeVault([entries[2]!], folders)} onLock={() => {}} generate={() => "x"} />));
    act(() => (nav('Работа') as HTMLElement).click());
    expect(text()).toContain(strings.emptyFolderTitle('Работа'));
  });

  it('sorts by clicking a column header', () => {
    mount();
    const header = [...container.querySelectorAll('[role=columnheader] button')].find((b) => b.textContent?.startsWith(strings.colLogin))!;
    act(() => (header as HTMLElement).click());
    act(() => (header as HTMLElement).click());
    expect(rowIds()).toEqual(['c', 'a', 'b']); // descending by login after a second click
  });
});

describe('main screen: detail', () => {
  it('password is hidden until the eye toggle; secret fields opt out of spellcheck/translate', () => {
    mount();
    act(() => row('a').click());
    const pw = container.querySelector('[data-testid=password]')!;
    expect(pw.textContent).not.toContain('pw-mail');
    expect(pw.getAttribute('spellcheck')).toBe('false');
    expect(pw.getAttribute('translate')).toBe('no');
    const eye = byLabel(strings.showPassword);
    act(() => eye.click());
    expect(pw.textContent).toBe('pw-mail');
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    expect(byLabel(strings.hidePassword)).toBeTruthy();
  });

  it('URL scheme guard: only http(s) gets an «Открыть сайт» link', () => {
    expect(safeUrl('https://a.example/x')).toBe('https://a.example/x');
    expect(safeUrl('http://a.example')).toBe('http://a.example/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'example.com', '']) expect(safeUrl(bad)).toBeNull();
    mount();
    act(() => row('a').click());
    const link = container.querySelector<HTMLAnchorElement>('a.btn')!;
    expect(link.href).toBe('https://mail.example.org/');
    expect(link.rel).toContain('noopener');
    act(() => row('b').click());
    expect(container.querySelector('a.btn')).toBeNull();
  });
});

describe('main screen: clipboard', () => {
  it('password copy shows a countdown and clears the clipboard after 30 s; login copy is plain', async () => {
    mount();
    act(() => row('a').click());
    vi.useFakeTimers();
    await act(async () => { btn(strings.copyPassword).click(); });
    expect(writeText).toHaveBeenLastCalledWith('pw-mail');
    expect(text()).toContain(strings.passwordCopied);
    expect(text()).toContain(strings.clearsIn(30));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(text()).toContain(strings.clearsIn(20));
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(writeText).toHaveBeenLastCalledWith('');
    expect(text()).not.toContain(strings.passwordCopied);

    await act(async () => { btn(strings.copyLogin).click(); });
    expect(writeText).toHaveBeenLastCalledWith('me@example.com');
    expect(text()).toContain(strings.loginCopied);
    expect(text()).not.toContain('очистится');
    writeText.mockClear();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('wipes when the tab returns after the deadline even though no interval fired (throttled timers)', async () => {
    mount();
    act(() => row('a').click());
    vi.useFakeTimers();
    await act(async () => { btn(strings.copyPassword).click(); });
    writeText.mockClear();
    vi.setSystemTime(Date.now() + 31_000); // clock moved, no timer callback ran
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(writeText).toHaveBeenCalledWith('');
    expect(text()).not.toContain(strings.passwordCopied);
  });

  it('a rejected wipe stays pending and is retried on focus, then stops', async () => {
    mount();
    act(() => row('a').click());
    vi.useFakeTimers();
    await act(async () => { btn(strings.copyPassword).click(); });
    writeText.mockClear();
    writeText.mockRejectedValue(new Error('document not focused'));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(writeText).toHaveBeenLastCalledWith('');
    writeText.mockResolvedValue(undefined);
    writeText.mockClear();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(writeText).toHaveBeenCalledTimes(1);
    writeText.mockClear();
    await act(async () => { window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(5_000); });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('clears the clipboard on lock and on pagehide, and reports a refused copy', async () => {
    const onLock = vi.fn();
    mount(undefined, onLock);
    act(() => row('a').click());
    await act(async () => { btn(strings.copyPassword).click(); });
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(writeText).toHaveBeenLastCalledWith('');
    await act(async () => { btn(strings.copyPassword).click(); });
    writeText.mockClear();
    act(() => container.querySelector<HTMLButtonElement>('button.lock')!.click());
    expect(writeText).toHaveBeenLastCalledWith('');
    expect(onLock).toHaveBeenCalled();

    writeText.mockRejectedValue(new Error('denied'));
    act(() => root.render(<MainScreen vault={fakeVault(entries, folders)} onLock={() => {}} generate={() => "x"} />));
    act(() => row('a').click());
    await act(async () => { btn(strings.copyLogin).click(); });
    expect(text()).toContain(strings.copyFailed);
  });
});

describe('main screen: keyboard and lock', () => {
  it('arrows/Home/End move selection; Enter focuses the detail panel; Ctrl+B copies login', async () => {
    mount();
    const grid = container.querySelector('[role=grid]')!;
    act(() => row('a').focus());
    key(row('a'), { key: 'ArrowDown' });
    await flush();
    expect(row('c').getAttribute('aria-selected')).toBe('true');
    key(row('c'), { key: 'End' });
    await flush();
    expect(row('b').getAttribute('aria-selected')).toBe('true');
    key(row('b'), { key: 'Home' });
    await flush();
    expect(row('a').getAttribute('aria-selected')).toBe('true');
    expect(row('a').tabIndex).toBe(0);
    expect(row('c').tabIndex).toBe(-1);
    key(row('a'), { key: 'Enter' });
    expect(document.activeElement).toBe(container.querySelector('aside'));
    key(row('a'), { code: 'KeyB', key: 'b', ctrlKey: true });
    await flush();
    expect(writeText).toHaveBeenLastCalledWith('me@example.com');
    expect(grid.getAttribute('aria-label')).toBe(strings.entriesLabel);
  });

  it('Ctrl+F and «/» focus search; typing in the grid moves to search; Esc clears it', () => {
    mount();
    const search = byLabel(strings.searchLabel) as HTMLInputElement;
    key(row('b'), { key: '/' });
    expect(document.activeElement).toBe(search);
    act(() => row('b').focus());
    key(row('b'), { code: 'KeyF', key: 'f', ctrlKey: true });
    expect(document.activeElement).toBe(search);
    act(() => row('b').focus());
    key(row('b'), { key: 'x' });
    expect(document.activeElement).toBe(search);
    type(search, 'dev');
    key(search, { key: 'Escape' });
    expect(search.value).toBe('');
  });

  it('Alt+L and the lock button call lock handler; screen state is owned by the flow (unmount drops it)', () => {
    const onLock = vi.fn();
    mount(undefined, onLock);
    key(row('b'), { code: 'KeyL', key: 'l', altKey: true });
    expect(onLock).toHaveBeenCalledTimes(1);
    act(() => root.render(<div />));
    expect(container.querySelector('[role=grid]')).toBeNull();
    expect(text()).not.toContain('pw-');
  });

  it('narrow: A–Z groups, key button copies without opening, Enter opens #/vault/<id> page', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    mount();
    expect([...container.querySelectorAll('.letter')].map((l) => l.textContent)).toEqual(['П', 'Х', 'G']);
    await act(async () => { byLabel(`${strings.copyPassword}: Git`).click(); });
    expect(writeText).toHaveBeenLastCalledWith('pw-git');
    key(row('a'), { key: 'Enter' });
    expect(window.location.hash).toBe('#/vault/a');
    await flush();
    act(() => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(container.querySelector('main.page')).not.toBeNull();
    expect(text()).toContain(strings.back);
  });

  it('narrow: the toolbar keeps menu, search, add and lock; the generator is in the drawer', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    mount();
    expect([...container.querySelectorAll('.toolbar button')]).toHaveLength(3);
    act(() => container.querySelector<HTMLElement>('.toolbar .menu-btn')!.click());
    const generator = [...container.querySelectorAll<HTMLElement>('.drawer-acts button')].find((b) => b.textContent === strings.generatorTitle)!;
    act(() => generator.click());
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
  });
});
