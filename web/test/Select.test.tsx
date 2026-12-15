// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Select } from '../src/Select';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let escaped = false;
const OPTS = [{ value: 'a', label: 'Один' }, { value: 'b', label: 'Два' }, { value: 'c', label: 'Три' }];
function Host() {
  const [v, setV] = useState('a');
  return <div onKeyDown={(e) => { if (e.key === 'Escape') escaped = true; }}><Select value={v} onChange={setV} options={OPTS} ariaLabel="x" /></div>;
}
beforeEach(() => {
  escaped = false;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  act(() => root.render(<Host />));
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const btn = () => container.querySelector<HTMLButtonElement>('[role=combobox]')!;
const key = (k: string) => act(() => void btn().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

describe('Select', () => {
  it('is closed at rest and shows the selected label', () => {
    expect(btn().getAttribute('aria-expanded')).toBe('false');
    expect(btn().textContent).toBe('Один');
    expect(container.querySelector('[role=listbox]')).toBeNull();
  });
  it('ArrowDown opens, arrows move, Enter picks', () => {
    key('ArrowDown');
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); // clamps at the last option
    key('Enter');
    expect(btn().textContent).toBe('Три');
    expect(container.querySelector('[role=listbox]')).toBeNull();
  });
  it('Home/End jump; Escape closes without picking and does not reach the dialog', () => {
    key(' '); key('End'); key('Home'); key('End');
    key('Escape');
    expect(btn().textContent).toBe('Один');
    expect(container.querySelector('[role=listbox]')).toBeNull();
    expect(escaped).toBe(false);
  });
  it('a click on an option picks it; the outside click closes', () => {
    act(() => btn().click());
    act(() => container.querySelector<HTMLElement>('[data-value=b]')!.click());
    expect(btn().textContent).toBe('Два');
    act(() => btn().click());
    act(() => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(container.querySelector('[role=listbox]')).toBeNull();
  });
});
