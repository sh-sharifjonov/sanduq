// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const writeText = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const codes = [{ code: '1234 5678', used: true }, { code: 'a1b2c-3d4e5', used: false }];
const byLabel = (l: string) => container.querySelector<HTMLElement>(`[aria-label="${l}"]`)!;
const click = (el: HTMLElement) => act(async () => { el.click(); await Promise.resolve(); });
const key = (el: Element, init: KeyboardEventInit) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
const field = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=dialog] label')]
  .find((l) => l.firstChild?.textContent?.trim() === label)!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
const setValue = (el: Element, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const save = () => act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === strings.save)!.click());
function open(vault: ReturnType<typeof fakeVault>, onSaved = vi.fn()) {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'generated'} onSaved={onSaved} />));
  const row = container.querySelector<HTMLElement>('[data-id=a]');
  if (row) act(() => { row.click(); row.focus(); });
  return vault;
}

describe('backup codes in the detail line', () => {
  it('hidden until the eye; a code is copied as a secret; the tick marks it as used and saves', async () => {
    const onSaved = vi.fn();
    const vault = open(fakeVault([entry({ id: 'a', title: 'GitHub', backupCodes: codes })]), onSaved);
    expect(container.querySelector('[data-testid=backup-left]')?.textContent).toBe(strings.backupCodesLeft(1, 2));
    expect(container.textContent).not.toContain('a1b2c-3d4e5');
    await click(byLabel(strings.showBackupCodes));
    await click(byLabel(strings.copyBackupCode(2, false)));
    expect(writeText).toHaveBeenCalledWith('a1b2c-3d4e5');
    expect(container.querySelector('.statusbar')?.textContent).toContain(strings.backupCodeCopied);
    expect(vault.find('a')!.backupCodes).toEqual(codes); // copying alone does not mark
    await click(byLabel(strings.backupCodeUsed(2)));
    expect(vault.find('a')!.backupCodes.map((c) => c.used)).toEqual([true, true]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(byLabel(strings.backupCodeUsed(2)).getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid=backup-left]')?.textContent).toBe(strings.backupCodesLeft(0, 2));
  });

  it('no codes: no field at all', () => {
    open(fakeVault([entry({ id: 'a', title: 'GitHub' })]));
    expect(container.querySelector('.kp-detail')?.textContent).not.toContain(strings.fieldBackupCodes);
  });
});

describe('backup codes in the editor', () => {
  it('a pasted list is split, the first codes warn about other devices, the field is masked', () => {
    const vault = open(fakeVault([]));
    key(container.querySelector('.vault-screen')!, { key: 'n', code: 'KeyN', altKey: true });
    const f = field(strings.fieldBackupCodes);
    expect(f.classList.contains('masked')).toBe(true);
    expect(f.hasAttribute('data-1p-ignore')).toBe(true); // Ctrl+C from the field goes through the wiping clipboard
    expect(container.querySelector('#codes-hint')?.textContent).toBe(strings.backupCodesHint(0));
    setValue(field(strings.fieldTitle), 'Google');
    setValue(f, 'SAVE YOUR BACKUP CODES\n1. 1234 5678\t2. 2345 6789');
    expect(container.querySelector('#codes-hint')?.textContent).toBe(`${strings.backupCodesHint(2)} ${strings.backupCodesUpdate}`);
    act(() => void f.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(f.value).toBe('1234 5678\n2345 6789');
    save();
    expect(vault.entriesList[0]!.backupCodes).toEqual([{ code: '1234 5678', used: false }, { code: '2345 6789', used: false }]);
  });

  it('editing something else, or adding a code, keeps the used marks', () => {
    const vault = open(fakeVault([entry({ id: 'a', title: 'GitHub', backupCodes: codes })]));
    key(document.activeElement!, { key: 'e', code: 'KeyE', ctrlKey: true });
    expect(container.querySelector('#codes-hint')?.textContent).toBe(strings.backupCodesHint(2));
    setValue(field(strings.fieldBackupCodes), '1234 5678\na1b2c-3d4e5\nnew-code-1');
    save();
    expect(vault.find('a')!.backupCodes).toEqual([...codes, { code: 'new-code-1', used: false }]);
  });
});
