// @vitest-environment jsdom
import { useState } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FieldMenu } from '../src/FieldMenu';
import { strings } from '../src/strings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let clip = '';
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  clip = 'from-clipboard';
  vi.stubGlobal('navigator', { clipboard: { readText: vi.fn(async () => clip), writeText: vi.fn(async (t: string) => { clip = t; }) } });
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); delete (window as { sanduqDesktop?: unknown }).sanduqDesktop; });

const seen: string[] = [];
function Form() {
  const [v, setV] = useState('hello world');
  seen.push(v);
  return (<><h1>Заголовок</h1><input aria-label="login" value={v} onChange={(e) => setV(e.target.value)} /><input aria-label="pw" type="password" defaultValue="secret" />
    <input aria-label="shown" type="text" data-1p-ignore defaultValue="hunter2-shown" /><span className="secret">visible-secret</span></>);
}
const input = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
const item = (label: string) => items().find((b) => b.textContent?.startsWith(label))!;
function rightClick(el: Element) {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 });
  act(() => { el.dispatchEvent(e); });
  return e;
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('field context menu', () => {
  it('outside fields: the browser menu is suppressed and none of ours opens', () => {
    act(() => root.render(<><Form /><FieldMenu /></>));
    expect(rightClick(container.querySelector('h1')!).defaultPrevented).toBe(true);
    expect(items()).toHaveLength(0);
  });

  it('text field: Cut / Copy / Paste / Select all; paste replaces the selection and React sees it', async () => {
    act(() => root.render(<><Form /><FieldMenu /></>));
    const f = input('login');
    f.focus();
    f.setSelectionRange(6, 11); // "world"
    expect(rightClick(f).defaultPrevented).toBe(true);
    expect(items().map((b) => b.textContent?.replace(/Ctrl\+.$/, ''))).toEqual([strings.editCut, strings.editCopy, strings.editPaste, strings.editSelectAll]);
    act(() => item(strings.editPaste).click());
    await flush();
    expect(f.value).toBe('hello from-clipboard');
    expect(seen.at(-1)).toBe('hello from-clipboard');
  });

  it('copy and cut write the selection; nothing selected — they are disabled', async () => {
    act(() => root.render(<><Form /><FieldMenu /></>));
    const f = input('login');
    f.focus();
    f.setSelectionRange(0, 5);
    rightClick(f);
    act(() => item(strings.editCut).click());
    await flush();
    expect(clip).toBe('hello');
    expect(f.value).toBe(' world');
    f.setSelectionRange(2, 2);
    rightClick(f);
    expect(item(strings.editCopy).getAttribute('aria-disabled')).toBe('true');
    expect(item(strings.editCut).getAttribute('aria-disabled')).toBe('true');
  });

  it('a hidden password field has no Cut / Copy', () => {
    act(() => root.render(<><Form /><FieldMenu /></>));
    rightClick(input('pw'));
    expect(items().map((b) => b.textContent?.replace(/Ctrl\+.$/, ''))).toEqual([strings.editPaste, strings.editSelectAll]);
  });

  describe('a revealed secret', () => {
    const key = (el: Element, type: 'copy' | 'cut') => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    };
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => { vi.useRealTimers(); });
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    it('copied from the menu is wiped after the delay from Settings', async () => {
      act(() => root.render(<><Form /><FieldMenu clearSec={10} /></>));
      const f = input('shown');
      f.setSelectionRange(0, 7);
      rightClick(f);
      act(() => item(strings.editCopy).click());
      await tick(0);
      expect(clip).toBe('hunter2');
      await tick(9_000);
      expect(clip).toBe('hunter2');
      await tick(1_000);
      expect(clip).toBe('');
    });

    it('Ctrl+C / Ctrl+X take the same path; a plain field keeps the browser copy', async () => {
      act(() => root.render(<><Form /><FieldMenu /></>));
      input('login').setSelectionRange(0, 5);
      expect(key(input('login'), 'copy')).toBe(false);
      const f = input('shown');
      f.setSelectionRange(0, 7);
      expect(key(f, 'cut')).toBe(true);
      await tick(0);
      expect(clip).toBe('hunter2');
      expect(f.value).toBe('-shown');
      await tick(30_000);
      expect(clip).toBe('');
    });

    it('a secret shown as text, selected with the mouse, is wiped too', async () => {
      act(() => root.render(<><Form /><FieldMenu /></>));
      const span = container.querySelector('span.secret')!;
      document.getSelection()!.selectAllChildren(span);
      expect(key(span, 'copy')).toBe(true);
      await tick(0);
      expect(clip).toBe('visible-secret');
      await tick(30_000);
      expect(clip).toBe('');
    });

    it('lock (remount) wipes at once', async () => {
      act(() => root.render(<><Form /><FieldMenu key="open" /></>));
      const f = input('shown');
      f.setSelectionRange(0, 7);
      key(f, 'copy');
      await tick(0);
      act(() => root.render(<><Form /><FieldMenu key="locked" /></>));
      await tick(0);
      expect(clip).toBe('');
    });

    it('Electron: goes through the guarded copy, not the plain edit command', async () => {
      const edit = vi.fn(async () => {});
      const copy = vi.fn(async () => {});
      (window as { sanduqDesktop?: unknown }).sanduqDesktop = { secure: { edit, copy, clear: vi.fn(async () => {}) } };
      act(() => root.render(<><Form /><FieldMenu clearSec={20} /></>));
      const f = input('shown');
      f.setSelectionRange(0, 7);
      rightClick(f);
      act(() => item(strings.editCopy).click());
      await tick(0);
      expect(copy).toHaveBeenCalledWith('hunter2', 'password', 20);
      expect(edit).not.toHaveBeenCalled();
    });
  });

  it('Electron: main performs the edit, the page does not read the clipboard', async () => {
    const edit = vi.fn(async () => {});
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { secure: { edit } };
    act(() => root.render(<><Form /><FieldMenu /></>));
    const f = input('login');
    f.focus();
    rightClick(f);
    act(() => item(strings.editPaste).click());
    await flush();
    expect(edit).toHaveBeenCalledWith('paste');
    expect(navigator.clipboard.readText).not.toHaveBeenCalled();
  });
});
