// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// RFC 6238 test secret "12345678901234567890"; at T=59 s the 6-digit SHA-1 code is 287082 with 1 s left.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const URI = `otpauth://totp/Sanduq?secret=${SECRET}`;

let container: HTMLDivElement;
let root: Root;
const writeText = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const flush = () => act(async () => { await Promise.resolve(); });
const setValue = (el: Element, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const field = (label: string) =>
  [...container.querySelectorAll<HTMLElement>('[role=dialog] label')]
    .find((l) => l.firstChild?.textContent?.trim() === label)!.querySelector<HTMLInputElement>('input, textarea, select')!;
const openEditor = () => act(() => void container.querySelector('.vault-screen')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'n', code: 'KeyN', altKey: true })));
const generate = () => 'generated-password';
const render = (vault = fakeVault([])) => { act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={generate} />)); return vault; };

describe('TOTP in the editor', () => {
  it('the field is masked like a password and a bare secret is stored as a normalised otpauth URI', () => {
    const vault = render();
    openEditor();
    const f = field(strings.fieldTotp);
    expect(f.type).toBe('password');
    expect(f.getAttribute('autocomplete')).toBe('new-password');
    expect(f.classList.contains('secret')).toBe(true);
    setValue(field(strings.fieldTitle), 'Bank');
    setValue(f, 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq');
    act(() => btn(strings.save).click());
    expect(vault.entriesList[0]!.totp).toBe(URI);
  });

  it('an unreadable value shows the error text, saves nothing and keeps the dialog', () => {
    const vault = render();
    openEditor();
    setValue(field(strings.fieldTitle), 'Bank');
    setValue(field(strings.fieldTotp), 'not base32 !!');
    act(() => btn(strings.save).click());
    expect(container.querySelector('[role=dialog] [role=alert]')?.textContent).toContain('TOTP');
    expect(vault.entriesList).toHaveLength(0);
  });

  it('a stored value that is not recognised stays as it is when the user edits something else', () => {
    const vault = render(fakeVault([entry({ id: 'a', title: 'Old', totp: 'otpauth://hotp/x?secret=ABC' })]));
    act(() => { const r = container.querySelector<HTMLElement>('[data-id=a]')!; r.click(); r.focus(); });
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'e', code: 'KeyE', ctrlKey: true })));
    setValue(field(strings.fieldTitle), 'Renamed');
    act(() => btn(strings.save).click());
    expect(vault.entriesList[0]).toMatchObject({ title: 'Renamed', totp: 'otpauth://hotp/x?secret=ABC' });
  });
});

describe('TOTP in the detail line', () => {
  const select = (vault: ReturnType<typeof fakeVault>) => {
    render(vault);
    act(() => { const r = container.querySelector<HTMLElement>('[data-id=a]')!; r.click(); r.focus(); });
  };

  it('shows the live code with the seconds left and copies it through the clipboard path', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(59_000);
    select(fakeVault([entry({ id: 'a', title: 'Bank', totp: URI })]));
    expect(container.querySelector('[data-testid=totp-code]')?.textContent).toBe('287 082');
    expect(container.querySelector('[data-testid=totp-left]')?.textContent).toBe(strings.totpSecondsLeft(1));
    act(() => void vi.advanceTimersByTime(1000)); // T=60: next window
    expect(container.querySelector('[data-testid=totp-code]')?.textContent).not.toBe('287 082');
    expect(container.querySelector('[data-testid=totp-left]')?.textContent).toBe(strings.totpSecondsLeft(30));
    act(() => void container.querySelector<HTMLButtonElement>(`button[aria-label="${strings.copyTotp}"]`)!.click());
    await flush();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]![0]).toMatch(/^\d{6}$/);
    expect(container.querySelector('.statusbar')?.textContent).toContain(strings.totpCopied);
  });

  it('unrecognised stored value: «TOTP не распознан», no code', () => {
    select(fakeVault([entry({ id: 'a', title: 'Bank', totp: 'garbage' })]));
    expect(container.querySelector('.kp-detail')?.textContent).toContain(strings.totpUnrecognized);
    expect(container.querySelector('[data-testid=totp-code]')).toBeNull();
  });

  it('no TOTP: no field at all', () => {
    select(fakeVault([entry({ id: 'a', title: 'Bank' })]));
    expect(container.querySelector('.kp-detail')?.textContent).not.toContain(strings.fieldTotp);
  });
});
