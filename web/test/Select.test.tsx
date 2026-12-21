// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Select } from '../src/Select';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let escaped = false;
const OPTS = [{ value: 'a', label: 'Один' }, { value: 'b', label: 'Два' }, { value: 'c', label: 'Три' }];
function Host() {
  const [v, setV] = useState('a');
  return <div onKeyDown={(e) => { if (e.key === 'Escape') escaped = true; }}><Select value={v} onChange={setV} options={OPTS} ariaLabel="x" className="pill-select" /></div>;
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
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });
  it('the trigger class (fixed pill height) is not put on the list', () => {
    key('ArrowDown');
    expect(container.querySelector('.select.pill-select')).not.toBeNull();
    expect(document.querySelector('[role=listbox]')?.className).toBe('select-list');
  });
  it('ArrowDown opens, arrows move, Enter picks', () => {
    key('ArrowDown');
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    key('ArrowDown'); key('ArrowDown'); key('ArrowDown'); // clamps at the last option
    key('Enter');
    expect(btn().textContent).toBe('Три');
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });
  it('Home/End jump; Escape closes without picking and does not reach the dialog', () => {
    key(' '); key('End'); key('Home'); key('End');
    key('Escape');
    expect(btn().textContent).toBe('Один');
    expect(document.querySelector('[role=listbox]')).toBeNull();
    expect(escaped).toBe(false);
  });
  it('a click on an option picks it; the outside click closes', () => {
    act(() => btn().click());
    act(() => document.querySelector<HTMLElement>('[data-value=b]')!.click());
    expect(btn().textContent).toBe('Два');
    act(() => btn().click());
    act(() => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });

  describe('overlay', () => {
    const rect = (top: number, height = 40) => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      { top, bottom: top + height, left: 50, right: 250, width: 200, height, x: 50, y: top, toJSON: () => ({}) });
    const list = () => document.querySelector<HTMLElement>('[role=listbox]')!;
    afterEach(() => vi.restoreAllMocks());

    it('is rendered on <body>, outside the card that holds the trigger, and positioned fixed below it', () => {
      rect(100);
      act(() => btn().click());
      expect(container.contains(list())).toBe(false);
      expect(list().parentElement).toBe(document.body);
      expect(list().style.top).toBe('146px'); // bottom 140 + gap 6
      expect(list().style.bottom).toBe('');
      expect(list().style.minWidth).toBe('200px');
    });
    it('flips upwards when there is no room below and caps its height', () => {
      rect(window.innerHeight - 60);
      act(() => btn().click());
      expect(list().style.top).toBe('');
      expect(list().style.bottom).toBe('66px'); // innerHeight - top + gap
      expect(parseInt(list().style.maxHeight, 10)).toBeLessThanOrEqual(300);
    });
    it('closes on resize and follows page scroll but not its own scroll', () => {
      const r = rect(100);
      act(() => btn().click());
      r.mockReturnValue({ top: 200, bottom: 240, left: 50, right: 250, width: 200, height: 40, x: 50, y: 200, toJSON: () => ({}) });
      act(() => void list().dispatchEvent(new Event('scroll')));
      expect(list().style.top).toBe('146px'); // own scroll does not move it
      act(() => void document.dispatchEvent(new Event('scroll')));
      expect(list().style.top).toBe('246px');
      act(() => void window.dispatchEvent(new Event('resize')));
      expect(document.querySelector('[role=listbox]')).toBeNull();
    });
  });
});
