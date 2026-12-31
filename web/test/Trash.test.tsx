// @vitest-environment jsdom
// Trash (ADR 0013): the delete dialog, the «Корзина» section, and that trashed entries are nowhere else in the UI.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen, type VaultView } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 24 * 3600 * 1000;
const PW = 'same-password-1';
const inTrash = () => [
  entry({ id: 't', title: 'Старая', username: 'old', password: PW, url: 'https://old.example', trashed: true, updatedAt: Date.now() - 5 * DAY }),
  entry({ id: 'u', title: 'Ещё', trashed: true, updatedAt: Date.now() }),
];
const live = () => [entry({ id: 'a', title: 'Почта', password: PW }), entry({ id: 'b', title: 'Git' })];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  window.localStorage.clear();
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

function mount(vault: VaultView, onSaved = vi.fn()) {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} onSaved={onSaved} />));
  return { vault, onSaved };
}
const nav = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=treeitem]')].find((n) => n.querySelector('.lbl')?.textContent === label)!;
const count = (label: string) => nav(label).querySelector('.n')!.textContent;
const byLabel = (label: string) => container.querySelector<HTMLButtonElement>(`.trash button[aria-label="${label}"]`)!;
const dialog = () => container.querySelector<HTMLElement>('[role=alertdialog]');
const btn = (label: string, at: ParentNode = dialog()!) => [...at.querySelectorAll('button')].find((b) => b.textContent === label)!;
const click = (el: Element) => act(async () => void (el as HTMLElement).click());
const askDelete = async () => {
  await click(container.querySelector('[data-id="b"]')!);
  await click(container.querySelector(`.toolbar button[aria-label="${strings.deleteEntry}"]`)!);
};

describe('deleting an entry', () => {
  it('moves it to the trash and warns about old clients only while the trash is empty', async () => {
    const { vault, onSaved } = mount(fakeVault(live()));
    await askDelete();
    expect(dialog()!.textContent).toContain(strings.deleteUpdate);
    await click(btn(strings.toTrash));
    expect(vault.trashList.map((e) => e.id)).toEqual(['b']);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(count(strings.trashTitle)).toBe('1');
    await click(container.querySelector('[data-id="a"]')!);
    await click(container.querySelector(`.toolbar button[aria-label="${strings.deleteEntry}"]`)!);
    expect(dialog()!.textContent).toContain(strings.deleteText);
    expect(dialog()!.textContent).not.toContain(strings.deleteUpdate);
  });
  it('can delete at once for good', async () => {
    const { vault } = mount(fakeVault(live()));
    await askDelete();
    await click(btn(strings.deleteForever));
    expect(vault.trashList).toEqual([]);
    expect(vault.entriesList.map((e) => e.id)).toEqual(['a']);
  });
});

describe('the trash section', () => {
  it('lists what was deleted with the days left, without the secrets, and nothing to edit or copy', async () => {
    mount(fakeVault([...live(), ...inTrash()]));
    await click(nav(strings.trashTitle));
    const rows = [...container.querySelectorAll('.trash li')].map((r) => r.textContent);
    expect(rows[0]).toContain('Старая');
    expect(rows[0]).toContain(strings.trashDaysLeft(25));
    expect(rows[1]).toContain(strings.trashDaysLeft(30));
    expect(container.innerHTML).not.toContain(PW);
    expect(container.querySelector('.kp-detail')).toBeNull();
    expect(container.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${strings.editEntry}"]`)!.disabled).toBe(true);
  });
  it('restores', async () => {
    const { vault, onSaved } = mount(fakeVault([...live(), ...inTrash()]));
    await click(nav(strings.trashTitle));
    await click(byLabel(strings.trashRestoreOf('Старая')));
    expect(vault.find('t')!.password).toBe(PW);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect([count(strings.allEntries), count(strings.trashTitle)]).toEqual(['3', '1']);
    expect(document.activeElement).toBe(container.querySelector('.trash'));
  });
  it('deletes one for good and empties the rest, both after a question', async () => {
    const { vault } = mount(fakeVault([...live(), ...inTrash()]));
    await click(nav(strings.trashTitle));
    await click(byLabel(strings.trashDeleteOf('Старая')));
    expect(vault.trashList).toHaveLength(2);
    await click(btn(strings.deleteForever));
    expect(vault.trashList.map((e) => e.id)).toEqual(['u']);
    await click(btn(strings.trashClear, container));
    await click(btn(strings.trashClearYes));
    expect(vault.trashList).toEqual([]);
    expect(container.querySelector('.trash h2')!.textContent).toBe(strings.trashEmpty);
    expect(vault.entriesList).toHaveLength(2);
  });
  it('a trashed entry is not in the list, the search, the favourites or the health check', async () => {
    window.localStorage.setItem('sanduq.favorites', '["t"]');
    mount(fakeVault([...live(), ...inTrash()]));
    expect(count(strings.allEntries)).toBe('2');
    expect(count(strings.favoritesItem)).toBe('0');
    expect(container.querySelector('.vc-chips')!.textContent).toContain(`${strings.healthReused} · 0`); // the same password only in the trash
    const search = container.querySelector<HTMLInputElement>('input.search')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Старая');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.empty-state h2')!.textContent).toBe(strings.noResultsTitle('Старая'));
  });
});
it('days left are declined', () => {
  expect([1, 2, 5, 11, 12, 21, 22, 30].map(strings.trashDaysLeft)).toEqual(
    ['1 день', '2 дня', '5 дней', '11 дней', '12 дней', '21 день', '22 дня', '30 дней'].map((d) => `Ещё ${d}`));
});
