// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  act(() => root.render(<App />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.theme;
});

function themeButtons(): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Тема"] button')];
}

describe('App shell', () => {
  it('renders the brand and the empty "open vault" state', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Sanduq');
    expect(html).toContain('Открыть хранилище');
    expect(html).not.toMatch(/\sstyle=/); // style-src 'self' — no inline style attributes
  });

  it('theme switch: native, tabbable toggle buttons with aria-pressed', () => {
    const buttons = themeButtons();
    expect(buttons.map((b) => b.textContent)).toEqual(['Системная', 'Светлая', 'Тёмная']);
    for (const b of buttons) {
      expect(b.type).toBe('button'); // native button: Tab focuses it, Enter/Space activate it
      expect(b.tabIndex).toBe(0);
      expect(b.getAttribute('role')).toBeNull();
    }
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('theme switch: pressing a button updates aria-pressed and the document theme', () => {
    const [system, , dark] = themeButtons();
    dark?.focus();
    expect(document.activeElement).toBe(dark);
    act(() => dark?.click());
    expect(themeButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect(document.documentElement.dataset.theme).toBe('dark');

    act(() => system?.click());
    expect(themeButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
