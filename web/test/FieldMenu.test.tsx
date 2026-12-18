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
  return (<><h1>Заголовок</h1><input aria-label="login" value={v} onChange={(e) => setV(e.target.value)} /><input aria-label="pw" type="password" defaultValue="secret" /></>);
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
