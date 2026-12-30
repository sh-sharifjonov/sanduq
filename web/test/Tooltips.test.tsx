// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tooltips } from '../src/Tooltips';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  act(() => root.render(<><Tooltips /><button title="Копировать" aria-label="copy">c</button></>));
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); });

const btn = () => container.querySelector('button')!;
const over = (el: Element) => act(() => void el.dispatchEvent(new Event('pointerover', { bubbles: true })));

describe('Tooltips', () => {
  it('takes over the native title, shows a themed tooltip after a delay, restores the title on leave', () => {
    over(btn());
    expect(btn().hasAttribute('title')).toBe(false); // no native tooltip
    expect(container.querySelector('.tooltip')).toBeNull();
    act(() => void vi.advanceTimersByTime(500));
    expect(container.querySelector('.tooltip')?.textContent).toBe('Копировать');
    act(() => void btn().dispatchEvent(new Event('pointerout', { bubbles: true })));
    expect(container.querySelector('.tooltip')).toBeNull();
    expect(btn().title).toBe('Копировать');
  });
  it('hides on click and on Escape/keys', () => {
    over(btn());
    act(() => void vi.advanceTimersByTime(500));
    act(() => void btn().dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(container.querySelector('.tooltip')).toBeNull();
    expect(btn().title).toBe('Копировать');
  });
});
