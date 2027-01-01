// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { CLEAR_SEARCH, ClearSearch } from '../src/main/ClearSearch';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Search() {
  const [q, setQ] = useState('почта');
  return <label><input value={q} onChange={(e) => setQ(e.target.value)} /><ClearSearch value={q} onClear={() => setQ('')} /></label>;
}

it('the clear button empties the search, returns focus to it and then goes away', () => {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  act(() => root.render(<Search />));
  const button = box.querySelector<HTMLElement>(`[aria-label="${CLEAR_SEARCH}"]`)!;
  act(() => button.click());
  const input = box.querySelector('input')!;
  expect(input.value).toBe('');
  expect(document.activeElement).toBe(input);
  expect(box.querySelector('button')).toBeNull();
  act(() => root.unmount());
});
