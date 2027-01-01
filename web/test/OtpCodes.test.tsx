// @vitest-environment jsdom
// «Коды 2FA» (ADR 0016): the section and adding codes. Pictures are decoded in qrImage.test.ts.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen, type VaultView } from '../src/main/MainScreen';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

const readQrImage = vi.hoisted(() => vi.fn());
vi.mock('../src/main/qrImage', async (orig) => ({ ...await orig<object>(), readQrImage }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// RFC 6238 (SHA-1) key: 287082 at 59 s, 353130 at 20 000 000 000 s.
const TOTP = 'otpauth://totp/Sanduq?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const site = (issuer: string, name: string, secret = 'JBSWY3DPEHPK3PXP') => `otpauth://totp/${issuer}:${name}?secret=${secret}&issuer=${issuer}`;
// Smallest encoder of an export: short fields, one length byte.
const str = (no: number, v: string) => String.fromCharCode(no * 8 + 2, v.length) + v;
const num = (no: number, v: number) => String.fromCharCode(no * 8, v);
const account = (issuer: string, name: string, key: string, type = 2) => str(1, str(1, key) + str(2, name) + str(3, issuer) + num(6, type));
const exported = (accounts: string[], index = 0, count = 1) =>
  `otpauth-migration://offline?data=${encodeURIComponent(btoa(accounts.join('') + num(3, count) + num(4, index) + num(5, 7)))}`;

let container: HTMLDivElement;
let root: Root;
const writeText = vi.fn(async (_: string) => {});
beforeEach(() => {
  readQrImage.mockReset();
  writeText.mockClear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  window.localStorage.clear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

function mount(vault: VaultView, onSaved = vi.fn()) {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} onSaved={onSaved} />));
  return { vault, onSaved };
}
const click = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());
const nav = (label: string) => [...container.querySelectorAll<HTMLElement>('[role=treeitem]')].find((n) => n.querySelector('.lbl')?.textContent === label)!;
const btn = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const dialog = () => container.querySelector<HTMLElement>('[role=dialog]');
const text = () => dialog()!.textContent!;
const openAdd = async () => { await click(nav(strings.codesTitle)); await click(btn(`${strings.otpAdd}…`)); };
async function link(value: string) {
  const el = dialog()!.querySelector<HTMLInputElement>('input[type=password]')!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
  await click(btn(strings.otpRead));
}
async function pictures(...texts: (string | Error)[]) {
  for (const t of texts) if (t instanceof Error) readQrImage.mockRejectedValueOnce(t); else readQrImage.mockResolvedValueOnce(t);
  const input = dialog()!.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: texts.map(() => new File(['x'], 'a.png', { type: 'image/png' })), configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 0)); });
}
async function choose(who: string, option: string) {
  await click(byLabel(strings.otpTargetOf(who)));
  await click([...document.querySelectorAll('[role=option]')].find((o) => o.textContent === option));
}

describe('the section', () => {
  it('lists only entries with a code; the click copies the code of that moment', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(20_000_000_000_000);
    mount(fakeVault([entry({ id: 'a', title: 'Почта' }), entry({ id: 'b', title: 'Git', username: 'me', totp: TOTP }), entry({ id: 'c', title: 'Сломан', totp: '!' })]));
    expect(nav(strings.codesTitle).querySelector('.n')!.textContent).toBe('2');
    await click(nav(strings.codesTitle));
    const list = container.querySelector(`section[aria-label="${strings.codesTitle}"]`)!;
    expect(list.textContent).toContain('353 130');
    expect(list.textContent).toContain(strings.totpUnrecognized);
    expect(list.textContent).not.toContain('Почта');
    expect(container.querySelector('.kp-detail')).toBeNull();
    now.mockReturnValue(59_000);
    await click(byLabel(strings.copyCodeOf('Git')));
    expect(writeText.mock.calls).toEqual([['287082']]);
    await click(byLabel(strings.openEntryOf('Git')));
    expect(container.querySelector('[data-id="b"]')!.getAttribute('aria-selected')).toBe('true');
  });
});

describe('adding', () => {
  it('moves an export: suggested entry, new entry, skipped one, the Google warning', async () => {
    const { vault, onSaved } = mount(fakeVault([entry({ id: 'g', title: 'GitHub', username: 'me', password: 'p' })]));
    await openAdd();
    await pictures(exported([account('GitHub', 'me', 'aaaaaaaaaa'), account('Google', 'me@gmail.com', 'bbbbbbbbbb'), account('Bank', 'x', 'cccccccccc', 1)]));
    expect(byLabel(strings.otpTargetOf('GitHub · me'))!.textContent).toBe('GitHub · me');
    expect(byLabel(strings.otpTargetOf('Google · me@gmail.com'))!.textContent).toBe(strings.otpNew);
    expect(text()).toContain(strings.otpSkipped.hotp);
    expect(text()).toContain(strings.otpGoogleAccount);
    expect(onSaved).not.toHaveBeenCalled();
    await click(btn(strings.otpSave(2)));
    expect(text()).toContain(strings.otpDone(2));
    expect(text()).toContain(strings.otpKeepOld);
    expect(vault.find('g')).toMatchObject({ password: 'p', totp: expect.stringContaining('otpauth://') });
    expect(vault.entriesList.map((e) => e.title)).toEqual(['GitHub', 'Google']);
    expect(onSaved).toHaveBeenCalledTimes(1);
    await click(btn(strings.otpFinish));
    expect(dialog()).toBeNull();
  });
  it('collects a split export from several pictures, or goes on without the rest', async () => {
    mount(fakeVault([]));
    await openAdd();
    await pictures(exported([account('A', 'a', 'aaaaaaaaaa')], 1, 3));
    await pictures(exported([account('A', 'a', 'aaaaaaaaaa')], 1, 3));
    expect(text()).toContain(strings.otpParts(1, 3, [1, 3]));
    await pictures(exported([account('B', 'b', 'bbbbbbbbbb')], 0, 3), site('C', 'c'));
    expect(text()).toContain(strings.otpMixed);
    await click(btn(strings.otpWithoutRest));
    expect(btn(strings.otpSave(2))).toBeTruthy();
  });
  it('takes a pasted screenshot; pasted text is left to the field', async () => {
    mount(fakeVault([]));
    await openAdd();
    const paste = async (files: File[]) => {
      const ev = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { files } });
      await act(async () => { dialog()!.querySelector('input[type=password]')!.dispatchEvent(ev); await new Promise((r) => setTimeout(r, 0)); });
      return ev.defaultPrevented;
    };
    expect(await paste([])).toBe(false);
    readQrImage.mockResolvedValueOnce(site('Mail', 'me'));
    expect(await paste([new File(['x'], 'image.png', { type: 'image/png' })])).toBe(true);
    expect(byLabel(strings.otpTargetOf('Mail · me'))).toBeTruthy();
  });
  it('lets the person choose; an entry with a code is not offered and never overwritten', async () => {
    const { vault } = mount(fakeVault([entry({ id: 'x', title: 'Есть', totp: site('Old', 'x') }), entry({ id: 'm', title: 'Почта' })]));
    await openAdd();
    await link(site('Mail', 'me', 'GEZDGNBVGY3TQOJQ'));
    await click(byLabel(strings.otpTargetOf('Mail · me')));
    expect([...document.querySelectorAll('[role=option]')].map((o) => o.textContent)).toEqual([strings.otpNew, strings.otpSkip, 'Почта']);
    await click(byLabel(strings.otpTargetOf('Mail · me')));
    await choose('Mail · me', strings.otpSkip);
    expect((btn(strings.otpSave(0)) as HTMLButtonElement).disabled).toBe(true);
    await choose('Mail · me', 'Почта');
    vault.update({ ...vault.find('m')!, totp: TOTP }); // came with a sync
    await click(btn(strings.otpSave(1)));
    expect(vault.find('m')!.totp).toBe(TOTP);
    expect(text()).toContain(strings.otpNotApplied('Mail · me'));
  });
  it('says where a known code already is, and explains a foreign QR code', async () => {
    mount(fakeVault([entry({ id: 'x', title: 'Есть', totp: site('Old', 'x') })]));
    await openAdd();
    await pictures('https://example.com');
    expect(dialog()!.querySelector('[role=alert]')!.textContent).toBe('Это не QR-код для входа в два шага.');
    await link(site('New', 'name'));
    expect(text()).toContain(strings.otpExists('Есть'));
  });
  it('the link field is masked', async () => {
    mount(fakeVault([]));
    await openAdd();
    expect(dialog()!.querySelectorAll('input:not([type=file]):not([type=password])')).toHaveLength(0);
  });
});
