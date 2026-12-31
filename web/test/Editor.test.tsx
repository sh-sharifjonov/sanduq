// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Sodium } from 'sanduq-core/src/sanduq';
import { generateSecret, passphraseEntropyBits, type GeneratorOptions } from 'sanduq-core/src/passphrase';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import type { SyncView } from '../src/main/SyncStatus';
import { strings } from '../src/strings';
import { entry, fakeVault, folder } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Real core generator over a CSPRNG stand-in (jsdom's realm breaks libsodium itself, see vaultJob.test.ts).
const fakeSodium = {
  randombytes_buf: (n: number) => crypto.getRandomValues(new Uint8Array(n)),
  memzero: () => undefined,
} as unknown as Sodium;
const generate = (o: GeneratorOptions) => generateSecret(fakeSodium, o);

const entries = [entry({ id: 'a', title: 'Почта', username: 'me', password: 'pw-mail', folderId: 'f1' })];
const folders = [folder('f1', 'Личное'), folder('f2', 'Работа')];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.location.hash = '';
});

const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const dialog = () => container.querySelector<HTMLElement>('[role=dialog]');
const alertDialog = () => container.querySelector<HTMLElement>('[role=alertdialog]');
const flush = () => act(async () => { await Promise.resolve(); });
const rowIds = () => [...container.querySelectorAll('[role=row][data-id]')].map((r) => r.getAttribute('data-id'));
const home = () => (container.contains(document.activeElement) ? document.activeElement! : container.querySelector('.vault-screen')!);
const key = (init: KeyboardEventInit, target: Element = home()) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
const setValue = (el: Element, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const field = (label: string) =>
  [...container.querySelectorAll<HTMLElement>('[role=dialog] label')]
    .find((l) => l.firstChild?.textContent?.trim() === label)!.querySelector<HTMLInputElement>('input, textarea, [role=combobox]')!;
const selectRow = () => {
  const row = container.querySelector<HTMLElement>('[data-id=a]')!;
  act(() => { row.click(); row.focus(); });
  return row;
};
const abtn = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role=alertdialog] button')].find((b) => b.textContent === label)!;

function render(vault = fakeVault(entries, folders), extra: { onSaved?: () => Promise<void>; sync?: SyncView } = {}) {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={generate} {...extra} />));
  return vault;
}

describe('editor', () => {
  it('Alt+N opens a new-entry dialog with a generated 20-character password', () => {
    render();
    key({ key: 'n', code: 'KeyN', altKey: true });
    expect(dialog()?.getAttribute('aria-label')).toBe(strings.newEntry);
    const pw = field(strings.fieldPassword);
    expect(pw.value).toHaveLength(20);
    expect(pw.type).toBe('password');
  });

  it('password field: new-password, no spellcheck, same secret styling as the detail view', () => {
    render();
    key({ key: 'n', code: 'KeyN', altKey: true });
    const pw = field(strings.fieldPassword);
    expect(pw.getAttribute('autocomplete')).toBe('new-password');
    expect(pw.getAttribute('spellcheck')).toBe('false');
    expect(pw.getAttribute('translate')).toBe('no');
    expect(pw.classList.contains('secret')).toBe(true);
    expect(pw.hasAttribute('data-1p-ignore')).toBe(true);
  });

  it('validation: the title is required; nothing is saved; there is no tags field', () => {
    const onSaved = vi.fn();
    const vault = render(undefined, { onSaved });
    key({ key: 'n', code: 'KeyN', altKey: true });
    act(() => btn(strings.save).click());
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe(strings.titleRequired);
    expect(dialog()?.textContent).not.toContain('Теги');
    expect(vault.entriesList).toHaveLength(1);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('save: adds the entry to the vault, persists via onSaved, closes and focuses the new row', async () => {
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const vault = render(undefined, { onSaved });
    key({ key: 'n', code: 'KeyN', altKey: true });
    setValue(field(strings.fieldTitle), 'Банк');
    setValue(field(strings.fieldLogin), 'user');
    act(() => field(strings.fieldFolder).click());
    act(() => document.querySelector<HTMLElement>('[role=listbox] [data-value=f2]')!.click());
    act(() => btn(strings.save).click());
    await flush();
    expect(dialog()).toBeNull();
    const added = vault.entriesList.find((e) => e.title === 'Банк')!;
    expect(added).toMatchObject({ username: 'user', folderId: 'f2' });
    expect(added.password).toHaveLength(20);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(rowIds()).toContain(added.id);
    expect(document.activeElement?.getAttribute('data-id')).toBe(added.id);
  });

  it('edit (Ctrl+E): changes the entry; the password in the detail view is updated', async () => {
    const onSaved = vi.fn();
    const vault = render(undefined, { onSaved });
    selectRow();
    key({ key: 'e', code: 'KeyE', ctrlKey: true });
    expect(dialog()?.getAttribute('aria-label')).toBe(strings.editEntry);
    expect(field(strings.fieldTitle).value).toBe('Почта');
    setValue(field(strings.fieldTitle), 'Почта 2');
    act(() => btn(strings.save).click());
    await flush();
    expect(vault.find('a')?.title).toBe('Почта 2');
    expect(container.querySelector('.d h2')?.textContent).toBe('Почта 2');
    expect(onSaved).toHaveBeenCalled();
  });

  it('Esc with unsaved edits asks first; «Продолжить правку» keeps the dialog, «Отменить изменения» drops it', () => {
    const vault = render();
    selectRow();
    key({ key: 'e', code: 'KeyE', ctrlKey: true });
    setValue(field(strings.fieldTitle), 'другое');
    key({ key: 'Escape' });
    expect(alertDialog()?.textContent).toContain(strings.discardText);
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(alertDialog()).toBeNull();
    expect(field(strings.fieldTitle).value).toBe('другое');
    key({ key: 'Escape' });
    act(() => btn(strings.discard).click());
    expect(dialog()).toBeNull();
    expect(vault.find('a')?.title).toBe('Почта');
  });

  it('Esc without edits closes at once and focus returns to the row', () => {
    render();
    const row = selectRow();
    key({ key: 'e', code: 'KeyE', ctrlKey: true });
    expect(dialog()).not.toBeNull();
    key({ key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('delete needs confirmation: cancel keeps the entry, confirm removes it and saves', async () => {
    const onSaved = vi.fn();
    const vault = render(undefined, { onSaved });
    selectRow();
    key({ key: 'e', code: 'KeyE', ctrlKey: true });
    act(() => btn(strings.delete).click());
    expect(alertDialog()?.getAttribute('aria-label')).toBe(strings.deleteTitle('Почта'));
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(alertDialog()).toBeNull();
    expect(vault.find('a')).toBeDefined();
    expect(onSaved).not.toHaveBeenCalled();
    act(() => btn(strings.delete).click());
    act(() => abtn(strings.toTrash).click());
    await flush();
    expect(vault.find('a')).toBeUndefined();
    expect(rowIds()).toEqual([]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });
});

describe('generator', () => {
  const open = () => key({ key: 'g', code: 'KeyG', ctrlKey: true });
  const out = () => container.querySelector('[data-testid=generated]')!.textContent ?? '';
  const check = (label: string) => [...container.querySelectorAll<HTMLInputElement>('[role=dialog] input[type=checkbox]')]
    .find((c) => c.parentElement?.textContent?.includes(label))!;

  it('Ctrl+G opens it; length, sets and «без похожих» are respected; entropy follows', () => {
    render();
    open();
    expect(out()).toHaveLength(20);
    act(() => check(strings.genUpper).click());
    act(() => check(strings.genDigits).click());
    act(() => check(strings.genSymbols).click());
    act(() => check(strings.genExcludeSimilar).click());
    setValue(container.querySelector('[role=dialog] input[type=range]')!, '30');
    for (let i = 0; i < 20; i++) {
      act(() => btn(strings.genNew).click());
      expect(out()).toMatch(/^[a-km-z]{30}$/); // lowercase only, no «l» (similar)
    }
    expect(container.querySelector('[data-testid=entropy]')?.textContent).toBe(strings.genEntropy(30 * Math.log2(25)));
  });

  it('strength bars describe the shown password, not the generator settings', () => {
    render(fakeVault([entry({ id: 'a', title: 'Почта', password: 'pw-mail' })]));
    selectRow(); // existing password «pw-mail»
    key({ key: 'e', code: 'KeyE', ctrlKey: true });
    const on = () => dialog()!.querySelectorAll('.bars span[data-on=true]').length;
    expect(on()).toBeLessThan(4);
    expect(dialog()!.querySelector('[data-testid=strength]')!.textContent).toContain(strings.strength.weak);
    expect(dialog()!.querySelector('[data-testid=entropy]')!.textContent).toContain('Новый пароль');
  });

  const radio = (label: string) => [...container.querySelectorAll<HTMLInputElement>('[role=dialog] input[type=radio]')]
    .find((r) => r.parentElement?.textContent?.trim() === label)!;
  const bars = () => dialog()!.querySelectorAll('.bars span[data-on=true]').length;
  const strength = () => dialog()!.querySelector('[data-testid=strength]')!.textContent;

  it('«Фраза»: words, separator, capitals and the digit are respected; switching back keeps the password settings', () => {
    render();
    open();
    setValue(container.querySelector('[role=dialog] input[type=range]')!, '30');
    act(() => radio(strings.genKindPassphrase).click());
    expect(radio(strings.genKindPassphrase).checked).toBe(true);
    expect(dialog()!.textContent).not.toContain(strings.genExcludeSimilar);
    act(() => radio(strings.genSeparators[' ']).click());
    expect(out()).toMatch(/^([A-Z][a-z-]*\d? ){5}[A-Z][a-z-]*\d?$/);
    expect(out().replace(/\D/g, '')).toHaveLength(1);
    act(() => check(strings.genCapitalize).click());
    act(() => check(strings.genDigit).click());
    act(() => dialog()!.querySelector<HTMLButtonElement>(`[aria-label="${strings.genMoreWords}"]`)!.click());
    expect(out()).toMatch(/^([a-z-]+ ){6}[a-z-]+$/);
    const before = out();
    act(() => btn(strings.genNew).click());
    expect(out()).not.toBe(before);
    act(() => radio(strings.genSeparators['']).click());
    expect(out()).toMatch(/^[a-z-]+$/);
    act(() => radio(strings.genKindPassword).click());
    expect(out()).toHaveLength(30);
  });

  it('the strength of a phrase comes from the number of words, not from its letters; fewer than 5 words are not offered', () => {
    render();
    open();
    act(() => radio(strings.genKindPassphrase).click());
    const entropy = () => dialog()!.querySelector('[data-testid=entropy]')!.textContent;
    expect(entropy()).toBe(strings.genPhraseEntropy(passphraseEntropyBits()));
    expect([bars(), strength()]).toEqual([4, expect.stringContaining(strings.strength.strong)]);
    act(() => check(strings.genDigit).click());
    for (let i = 0; i < 3; i++) act(() => dialog()!.querySelector<HTMLButtonElement>(`[aria-label="${strings.genFewerWords}"]`)!.click());
    expect(entropy()).toBe(strings.genPhraseEntropy(5 * Math.log2(7776)));
    // By its 30-odd characters the meter would call it «Надёжный».
    expect([bars(), strength()]).toEqual([3, expect.stringContaining(strings.strength.medium)]);
  });

  it('editor: a generated phrase replaces the password; once edited by hand the meter goes back to the text', () => {
    render();
    key({ key: 'n', code: 'KeyN', altKey: true });
    act(() => radio(strings.genKindPassphrase).click());
    act(() => check(strings.genDigit).click());
    expect(field(strings.fieldPassword).value.split('-').length).toBeGreaterThanOrEqual(6);
    expect(strength()).toContain(strings.strength.medium);
    setValue(field(strings.fieldPassword), 'short');
    expect(strength()).toContain(strings.strength.weak);
  });

  it('the last character set cannot be switched off', () => {
    render();
    open();
    for (const l of [strings.genUpper, strings.genDigits, strings.genSymbols]) act(() => check(l).click());
    act(() => check(strings.genLower).click());
    expect(check(strings.genLower).checked).toBe(true);
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe(strings.genOneSet);
  });

  it('«Копировать пароль» copies the shown password; Esc closes', () => {
    render();
    open();
    const shown = out();
    act(() => btn(strings.genCopy).click());
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(shown);
    key({ key: 'Escape' });
    expect(dialog()).toBeNull();
  });

  it('inside the editor «Сгенерировать заново» replaces the password using the chosen options', () => {
    render();
    key({ key: 'n', code: 'KeyN', altKey: true });
    const pw = field(strings.fieldPassword);
    const before = pw.value;
    act(() => check(strings.genSymbols).click());
    setValue(container.querySelector('[role=dialog] input[type=range]')!, '40');
    expect(field(strings.fieldPassword).value).toHaveLength(40);
    expect(field(strings.fieldPassword).value).not.toBe(before);
    expect(field(strings.fieldPassword).value).toMatch(/^[A-Za-z0-9]{40}$/);
  });
});

describe('sync banners in the main screen', () => {
  const view = (patch: Partial<SyncView['state']>) => ({
    state: { indicator: 'idle' as const, lastSyncedAt: null, popupBlocked: false, problem: null, ...patch },
    retry: vi.fn(),
    reconnect: vi.fn(),
  });

  it('authRequired: status text, banner and «Переподключить Google» from the click; editing still works', async () => {
    const sync = view({ indicator: 'authRequired' });
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const vault = render(undefined, { sync, onSaved });
    expect(container.querySelector('.statusbar')?.textContent).toContain(strings.syncAuth);
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerAuth);
    act(() => btn(strings.reconnectGoogle).click());
    expect(sync.reconnect).toHaveBeenCalledTimes(1);
    key({ key: 'n', code: 'KeyN', altKey: true });
    setValue(field(strings.fieldTitle), 'Оффлайн');
    act(() => btn(strings.save).click());
    await flush();
    expect(vault.entriesList.some((e) => e.title === 'Оффлайн')).toBe(true);
    expect(onSaved).toHaveBeenCalled();
  });

  it('popup blocked: the banner says so; needsPassword: banner only', () => {
    render(undefined, { sync: view({ indicator: 'authRequired', popupBlocked: true }) });
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerPopupBlocked);
    act(() => root.render(<MainScreen vault={fakeVault([])} onLock={() => {}} generate={generate} sync={view({ indicator: 'needsPassword', sameVault: true })} />));
    expect(container.querySelector('.banner')?.textContent).toContain(strings.bannerNeedsPassword);
    expect(container.querySelector('.statusbar')?.textContent).toContain(strings.syncNeedsPassword);
  });

  it('a failed browser copy is reported (no IndexedDB), the edit stays in memory', async () => {
    const vault = render(undefined, { onSaved: () => Promise.reject(new Error('idb')) });
    key({ key: 'n', code: 'KeyN', altKey: true });
    setValue(field(strings.fieldTitle), 'X');
    act(() => btn(strings.save).click());
    await flush();
    await flush();
    expect(container.querySelector('.banner p')?.textContent).toBe(strings.noIndexedDb);
    expect(vault.entriesList.some((e) => e.title === 'X')).toBe(true);
  });
});
