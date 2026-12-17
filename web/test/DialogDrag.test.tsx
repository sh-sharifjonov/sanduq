// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Dialog } from '../src/main/Editor';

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
});

// jsdom has no PointerEvent; React only looks at the event type.
const fire = (target: EventTarget, type: string, x: number, y: number) =>
  act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })));

describe('Dialog drag by the title', () => {
  it('moves the dialog with the pointer and stops on release', () => {
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}} closable><p>…</p></Dialog>));
    const box = container.querySelector<HTMLElement>('.modal')!;
    fire(container.querySelector('.dlg-head h2')!, 'pointerdown', 100, 100);
    expect(box.classList.contains('dragging')).toBe(true);
    fire(window, 'pointermove', 180, 140);
    expect(box.style.translate).toBe('80px 40px');
    fire(window, 'pointerup', 180, 140);
    expect(box.classList.contains('dragging')).toBe(false);
    fire(window, 'pointermove', 400, 400); // released: no more moves
    expect(box.style.translate).toBe('80px 40px');
  });
  it('a press on a header button does not start a drag', () => {
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}} closable><p>…</p></Dialog>));
    fire(container.querySelector('.dlg-x')!, 'pointerdown', 100, 100);
    fire(window, 'pointermove', 180, 140);
    expect(container.querySelector<HTMLElement>('.modal')!.style.translate).toBe('');
  });
  it('the title never goes above the top edge', () => {
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}}><p>…</p></Dialog>));
    fire(container.querySelector('.modal > h2')!, 'pointerdown', 100, 100);
    fire(window, 'pointermove', 200, -500);
    expect(container.querySelector<HTMLElement>('.modal')!.style.translate).toMatch(/^100px( 0px)?$/); // y clamped to 0 (CSSOM drops a zero y)
  });
});
