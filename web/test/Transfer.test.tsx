// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import type { TransferPort } from '../src/main/Transfer';
import { strings } from '../src/strings';
import { entry, fakeVault } from './fakeVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let created: string[];
let blobs: Blob[];
let revoked: ReturnType<typeof vi.fn>;
const port = (ok = true): TransferPort => ({
  addFolder: (name, parent) => (created.push(`${parent}>${name}`), { id: `fid-${created.length}` }),
  save: () => '{"fake":"encrypted"}',
  verifyPassword: async (pw) => ok && pw === 'master-fake',
});
beforeEach(() => {
  created = [];
  blobs = [];
  revoked = vi.fn();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  URL.createObjectURL = (b: Blob | MediaSource) => (blobs.push(b as Blob), 'blob:fake');
  URL.revokeObjectURL = revoked as unknown as typeof URL.revokeObjectURL;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const btn = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
const text = () => document.body.textContent ?? '';
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
function mount(vault = fakeVault([entry({ id: 'a', title: 'Old' })]), p = port(), onSaved = vi.fn()) {
  act(() => root.render(<MainScreen vault={vault} onLock={() => {}} generate={() => 'x'} transfer={p} onSaved={onSaved} />));
  return { vault, onSaved };
}
function menu(item: string) {
  act(() => { [...container.querySelectorAll<HTMLElement>('[role=menubar] > button')].find((b) => b.textContent === strings.menuFile)!.click(); });
  act(() => { [...document.querySelectorAll<HTMLElement>('[role^=menuitem]')].find((m) => m.textContent?.startsWith(item))!.click(); });
}
async function chooseFile(content: string) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [new File([content], 'x.csv')], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await tick();
}
function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('import CSV', () => {
  it('previews, then imports with folders, keeping duplicates and non-http urls as text, and persists', async () => {
    const { vault, onSaved } = mount();
    menu(strings.importCsv);
    await chooseFile('name,url,username,password,note,folder\nOld,javascript:alert(1),u,fake-pw,,Work/Dev\nOld,https://x.test,u,fake-pw,,Work\n');
    expect(text()).toContain(strings.importPreview('Chrome', 2, 2));
    expect(text()).toContain(strings.importDuplicates);
    expect(text()).toContain(strings.importNonHttp(1));
    expect(vault.entriesList).toHaveLength(1); // nothing before the button
    act(() => btn(strings.importRun).click());
    expect(created).toEqual(['>Work', 'fid-1>Dev']);
    expect(vault.entriesList.map((e) => e.title)).toEqual(['Old', 'Old', 'Old']);
    expect(vault.entriesList.find((e) => e.url.startsWith('javascript:'))?.folderId).toBe('fid-2');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
  it('shows an error for an unknown format and keeps the import disabled', async () => {
    const { vault } = mount();
    menu(strings.importCsv);
    await chooseFile('a,b\n1,2\n');
    expect(text()).toContain(strings.importUnknown);
    expect(btn(strings.importRun).disabled).toBe(true);
    expect(vault.entriesList).toHaveLength(1);
  });
  it('Cancel leaves the vault alone', async () => {
    const { vault } = mount();
    menu(strings.importCsv);
    await chooseFile('name,url,username,password\nA,,u,fake\n');
    act(() => [...document.querySelectorAll<HTMLElement>('.dlg-x')].at(-1)!.click());
    expect(vault.entriesList).toHaveLength(1);
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });
});

describe('export', () => {
  it('CSV: wrong master password downloads nothing', async () => {
    mount(undefined, port());
    menu(strings.exportCsv);
    expect(text()).toContain(strings.exportWarn);
    type(document.querySelector<HTMLInputElement>('input[type=password]')!, 'nope');
    await act(async () => { document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await tick();
    expect(text()).toContain(strings.wrongPassword);
    expect(blobs).toHaveLength(0);
  });
  it('CSV: right password downloads the file and revokes the URL', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    mount(fakeVault([entry({ id: 'a', title: 'Old' }), entry({ id: 't', title: 'Trashed', trashed: true })]));
    menu(strings.exportCsv);
    type(document.querySelector<HTMLInputElement>('input[type=password]')!, 'master-fake');
    await act(async () => { document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(blobs).toHaveLength(1);
    const csv = await blobs[0]!.text();
    expect(csv).toContain('name,url,username,password,note,folder');
    expect(csv).toContain('Old');
    expect(csv).not.toContain('Trashed'); // ADR 0013
    expect(revoked).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(revoked).toHaveBeenCalledWith('blob:fake');
  });
  it('.sanduq: downloads the encrypted file as is, no password asked', async () => {
    mount();
    menu(strings.exportSanduq);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(await blobs[0]!.text()).toBe('{"fake":"encrypted"}');
  });
});
