// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { Confirm, Dialog } from '../src/main/Editor';
import { SettingsDialog } from '../src/SettingsPage';
import { DEFAULT_SETTINGS } from '../src/settings';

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
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}}><p>…</p></Dialog>));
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
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}}><p>…</p></Dialog>));
    fire(container.querySelector('.dlg-x')!, 'pointerdown', 100, 100);
    fire(window, 'pointermove', 180, 140);
    expect(container.querySelector<HTMLElement>('.modal')!.style.translate).toBe('');
  });
  it('the title never goes above the top edge', () => {
    act(() => root.render(<Dialog title="Окно" onEscape={() => {}}><p>…</p></Dialog>));
    fire(container.querySelector('.dlg-head h2')!, 'pointerdown', 100, 100);
    fire(window, 'pointermove', 200, -500);
    expect(container.querySelector<HTMLElement>('.modal')!.style.translate).toMatch(/^100px( 0px)?$/); // y clamped to 0 (CSSOM drops a zero y)
  });
});

describe('every dialog has the round × and no «Отмена»', () => {
  it('Dialog: × closes, the title drags', () => {
    const onEscape = vi.fn();
    act(() => root.render(<Dialog title="Окно" onEscape={onEscape}><p>…</p></Dialog>));
    expect(container.querySelector('.dlg-x')!.getAttribute('aria-label')).toBe('Закрыть');
    act(() => void (container.querySelector('.dlg-x') as HTMLElement).click());
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
  it('Confirm: only the action button; × is «no»', () => {
    const onNo = vi.fn(), onYes = vi.fn();
    act(() => root.render(<Confirm title="Удалить?" text="…" yes="Удалить" onYes={onYes} onNo={onNo} />));
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['', 'Удалить']);
    act(() => void (container.querySelector('.dlg-x') as HTMLElement).click());
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(onYes).not.toHaveBeenCalled();
  });
  it('Settings: Сохранить applies the draft, × discards it, the header drags the dialog', () => {
    const onChange = vi.fn(), onClose = vi.fn();
    act(() => root.render(<SettingsDialog settings={DEFAULT_SETTINGS} onChange={onChange} onClose={onClose} />));
    fire(container.querySelector('.sdlg-title')!, 'pointerdown', 100, 100);
    fire(window, 'pointermove', 200, 120);
    fire(window, 'pointerup', 200, 120);
    expect(container.querySelector<HTMLElement>('.sdlg')!.style.translate).toBe('100px 20px');
    act(() => void (container.querySelector('.sdlg .dlg-x') as HTMLElement).click());
    expect(onChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => void [...container.querySelectorAll('button')].find((b) => b.textContent === 'Сохранить')!.click());
    expect(onChange).toHaveBeenCalledWith(DEFAULT_SETTINGS);
  });
});
