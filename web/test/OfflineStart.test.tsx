// @vitest-environment jsdom
// Electron (offlineFirst): the local .sanduq file is the vault; Google is optional and never attaches silently.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault, rotationStubs } from './fakeVault';
import { App } from '../src/App';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { fakeEngine, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PASSWORD = 'correct horse battery';
const stubVault = fakeVault([]) as unknown as Vault;
const vaults = (): VaultService => ({
  ...rotationStubs,
  create: async () => ({ json: 'NEW-FILE', vault: stubVault }),
  open: vi.fn(async (_j: string, p: string) => { if (p !== PASSWORD) throw new VaultOpenError('wrong-password'); return stubVault; }),
});
const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
function remoteWith(file: string | null) {
  return {
    getInfo: vi.fn(async () => (file === null ? null : info)),
    download: vi.fn(async () => ({ json: file ?? '', info })),
    upload: vi.fn(async () => info),
  } satisfies RemoteVaultStorage;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => { container = document.body.appendChild(document.createElement('div')); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); delete (window as { sanduqDesktop?: unknown }).sanduqDesktop; });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? '';
const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const field = (n: number) => container.querySelectorAll('input[type=password]')[n] ?? null;
function type(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function start(d: Partial<FlowDeps> & Pick<FlowDeps, 'remote'>, local = memoryLocal()) {
  const signIn = vi.fn(() => Promise.resolve());
  const deps: FlowDeps = { auth: { signIn, cancel: () => {} }, vaults: vaults(), local, engine: fakeEngine(), generate: () => 'x', offlineFirst: true, ...d };
  act(() => root.render(<App deps={deps} />));
  await flush();
  return { deps, signIn, local };
}

describe('Electron offline-first start', () => {
  it('no local file: start screen offers create / take from Drive, and Google is not touched', async () => {
    const remote = remoteWith('DRIVE');
    const { signIn } = await start({ remote });
    expect(button(strings.createLocal)).toBeTruthy();
    expect(button(strings.takeFromDrive)).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
    expect(remote.getInfo).not.toHaveBeenCalled();
  });

  it('create works without Google: only the local file is written, nothing is uploaded', async () => {
    const remote = remoteWith(null);
    const { local, signIn } = await start({ remote });
    act(() => button(strings.createLocal)?.click());
    type(field(0), PASSWORD);
    type(field(1), PASSWORD);
    act(() => container.querySelectorAll('input[type=checkbox]').forEach((c) => (c as HTMLInputElement).click())); // understood on, emergency kit off
    act(() => button(strings.createVault)?.click());
    await flush();
    await flush();
    expect(await local.read()).toBe('NEW-FILE');
    expect(signIn).not.toHaveBeenCalled();
    expect(remote.upload).not.toHaveBeenCalled();
    expect(remote.getInfo).not.toHaveBeenCalled();
  });

  it('open file: the main-process dialog runs, then the new file goes to unlock', async () => {
    const local = memoryLocal();
    const open = vi.fn(async () => { await local.write('OTHER'); return true; });
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { vaultFile: { open } };
    await start({ remote: remoteWith(null) }, local);
    act(() => button(strings.openFileDots)?.click());
    await flush();
    expect(open).toHaveBeenCalled();
    expect(field(0)).not.toBeNull();
    expect(text()).toContain(strings.unlockFileTitle);
  });

  it('unlock plate: shows the local file and «Сменить» goes through the existing open-file dialog (no network, no e-mail)', async () => {
    const local = memoryLocal();
    await local.write('FILE');
    const open = vi.fn(async () => { await local.write('OTHER'); return true; });
    const path = vi.fn(async () => 'C:\\Users\\me\\Documents\\Sanduq\\my.sanduq');
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { vaultFile: { open, path } };
    const remote = remoteWith(null);
    await start({ remote }, local);
    const plate = container.querySelector('.plate')!;
    expect(plate.querySelector('b')!.textContent).toBe('my.sanduq');
    expect(plate.textContent).toContain('C:\\Users\\me\\Documents\\Sanduq\\my.sanduq');
    expect(plate.textContent).not.toContain('@');
    act(() => button(strings.plateSwitch)?.click());
    await flush();
    expect(open).toHaveBeenCalledTimes(1);
    expect(remote.getInfo).not.toHaveBeenCalled();
    expect(container.querySelector('.plate')).not.toBeNull(); // the other file is now at the unlock screen
  });

  it('take from Drive: shows what was found and downloads only after confirmation', async () => {
    const remote = remoteWith('DRIVE');
    const { signIn, local } = await start({ remote });
    act(() => button(strings.takeFromDrive)?.click());
    await flush();
    expect(signIn).toHaveBeenCalled();
    expect(text()).toContain(strings.driveFoundTitle);
    expect(text()).toContain('vault.sanduq');
    expect(remote.download).not.toHaveBeenCalled(); // never attached silently
    expect(await local.read()).toBeNull();
    act(() => button(strings.driveDownload)?.click());
    await flush();
    expect(remote.download).toHaveBeenCalledTimes(1);
    type(field(0), PASSWORD);
    act(() => button(strings.open)?.click());
    await flush();
    await flush();
    expect(await local.read()).toBe('DRIVE'); // the file is written only after the password opened it
  });

  it('take from Drive, cancel: nothing is downloaded or written', async () => {
    const remote = remoteWith('DRIVE');
    const { local } = await start({ remote });
    act(() => button(strings.takeFromDrive)?.click());
    await flush();
    act(() => button(strings.cancel)?.click());
    expect(remote.download).not.toHaveBeenCalled();
    expect(await local.read()).toBeNull();
    expect(button(strings.createLocal)).toBeTruthy();
  });

  it('take from Drive with no vault there: says so', async () => {
    const { local } = await start({ remote: remoteWith(null) });
    act(() => button(strings.takeFromDrive)?.click());
    await flush();
    expect(text()).toContain(strings.noDriveVault);
    expect(await local.read()).toBeNull();
  });

  it('local file exists: unlock directly, no Google sign-in and no Drive request', async () => {
    const local = memoryLocal();
    await local.write('LOCAL');
    const remote = remoteWith('DRIVE');
    const { signIn, deps } = await start({ remote }, local);
    expect(text()).toContain(strings.unlockLocalTitle);
    type(field(0), PASSWORD);
    act(() => button(strings.open)?.click());
    await flush();
    await flush();
    expect(deps.vaults.open).toHaveBeenCalledWith('LOCAL', PASSWORD);
    expect(signIn).not.toHaveBeenCalled();
    expect(remote.getInfo).not.toHaveBeenCalled();
    expect(remote.download).not.toHaveBeenCalled();
  });

  it('opened without Google: the banner offers «Подключить Google Drive»', async () => {
    const local = memoryLocal();
    await local.write('LOCAL');
    const engine = fakeEngine({ status: 'authRequired' });
    await start({ remote: remoteWith(null), engine }, local);
    type(field(0), PASSWORD);
    act(() => button(strings.open)?.click());
    await flush();
    await flush();
    expect(button(strings.connectGoogle)).toBeTruthy();
    expect(text()).toContain(strings.bannerConnect);
  });
});

describe('Electron: where a new vault goes', () => {
  const opt = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('.opt-btn')].find((b) => b.textContent === label)!;
  it('«Создать хранилище» asks for the place first, then the create screen names the file', async () => {
    const chooseNew = vi.fn(async () => true as const);
    const path = vi.fn(async () => 'D:\\Vaults\\family.sanduq');
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { vaultFile: { open: vi.fn(), chooseNew, path } };
    await start({ remote: remoteWith(null) });
    act(() => opt(strings.createLocal).click());
    await flush();
    expect(chooseNew).toHaveBeenCalledTimes(1);
    expect(text()).toContain(strings.createWhere('D:\\Vaults\\family.sanduq'));
  });
  it('cancelled dialog: stays on the start screen; an existing file is never replaced — the user is told to open it', async () => {
    const chooseNew = vi.fn<() => Promise<boolean | 'exists'>>(async () => false);
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { vaultFile: { open: vi.fn(), chooseNew, path: vi.fn(async () => null) } };
    await start({ remote: remoteWith(null) });
    act(() => opt(strings.createLocal).click());
    await flush();
    expect(text()).not.toContain(strings.createTitle);
    chooseNew.mockResolvedValueOnce('exists');
    act(() => opt(strings.createLocal).click());
    await flush();
    expect(text()).toContain(strings.createFileExists);
    expect(text()).not.toContain(strings.createTitle);
  });
});
