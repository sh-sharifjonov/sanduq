// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeVault } from './fakeVault';
import { App } from '../src/App';
import { GoogleAuthError } from '../src/google/GoogleAuth';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PASSWORD = 'correct horse battery';
const FILE = 'encrypted-file';

// Crypto is covered by vaultJob.test.ts (jsdom's realm breaks libsodium); here only the VaultService contract.
const stubVault = fakeVault([]) as unknown as Vault;
function fakeVaults(): VaultService {
  return {
    create: async () => ({ json: FILE, vault: stubVault }),
    open: async (_json, password) => {
      if (password !== PASSWORD) throw new VaultOpenError('wrong-password');
      return stubVault;
    },
  };
}

function fakeRemote(file: string | null): RemoteVaultStorage & { uploaded: string[] } {
  const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
  const uploaded: string[] = [];
  return {
    uploaded,
    getInfo: async () => (file === null ? null : info),
    download: async () => ({ json: file ?? '', info }),
    upload: async (json) => {
      uploaded.push(json);
      return info;
    },
  };
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const render = (deps: FlowDeps) => act(() => root.render(<App deps={deps} />));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = () => container.textContent ?? '';
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

function type(el: Element | null, value: string) {
  const input = el as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const field = (n: number) => container.querySelectorAll('input[type=password]')[n] ?? null;

async function signIn(deps: FlowDeps) {
  render(deps);
  act(() => button(strings.signIn).click());
  await flush();
}
const okAuth = () => ({ signIn: () => Promise.resolve(), cancel: () => {} });

describe('vault flow', () => {
  it('popup blocked: shows the UI.md text and keeps the sign-in button', async () => {
    const auth = { signIn: () => Promise.reject(new GoogleAuthError('popup-blocked', 'x')), cancel: () => {} };
    await signIn({ auth, remote: fakeRemote(null), vaults: fakeVaults() });
    expect(text()).toContain(strings['signIn:popup-blocked']);
    expect(button(strings.signIn).disabled).toBe(false);
  });

  it('file exists: unlock with the right password opens the vault', async () => {
    const file = FILE;
    await signIn({ auth: okAuth(), remote: fakeRemote(file), vaults: fakeVaults() });
    expect(text()).toContain('Найдено хранилище в Google Drive');
    type(field(0), PASSWORD);
    act(() => button(strings.open).click());
    await flush();
    expect(text()).toContain(strings.emptyVaultTitle);
  });

  it('wrong password: alert under the field, field cleared and focused, no vault', async () => {
    const file = FILE;
    await signIn({ auth: okAuth(), remote: fakeRemote(file), vaults: fakeVaults() });
    type(field(0), 'not the password');
    act(() => button(strings.open).click());
    await flush();
    await flush();
    expect(container.querySelector('[role=alert]')?.textContent).toBe(strings.wrongPassword);
    expect((field(0) as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(field(0));
    expect(text()).not.toContain(strings.emptyVaultTitle);
  });

  it('shows the KDF explanation only after 1.5 s of work', async () => {
    const file = FILE;
    let finish: (v: Vault) => void = () => {};
    const vaults: VaultService = { ...fakeVaults(), open: () => new Promise((r) => (finish = r)) };
    await signIn({ auth: okAuth(), remote: fakeRemote(file), vaults });
    type(field(0), PASSWORD);
    vi.useFakeTimers();
    act(() => button(strings.open).click());
    expect(text()).toContain(strings.opening);
    expect(text()).not.toContain(strings.kdfHint);
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(text()).toContain(strings.kdfHint);
    finish(stubVault);
  });

  it('no file: create validates, then creates and uploads the encrypted file', async () => {
    const remote = fakeRemote(null);
    await signIn({ auth: okAuth(), remote, vaults: fakeVaults() });
    expect(text()).toContain(strings.createTitle);
    expect(text()).toContain(strings.noRecoveryWarning);
    const submit = () => button(strings.createVault);
    type(field(0), 'short');
    expect(text()).toContain(strings.passwordTooShort);
    type(field(0), PASSWORD);
    type(field(1), PASSWORD + 'x');
    expect(text()).toContain(strings.passwordMismatch);
    type(field(1), PASSWORD);
    expect(submit().disabled).toBe(true); // checkbox not ticked
    act(() => (container.querySelector('input[type=checkbox]') as HTMLInputElement).click());
    expect(submit().disabled).toBe(false);
    act(() => submit().click());
    await flush();
    await flush();
    expect(text()).toContain(strings.emptyVaultTitle);
    expect(remote.uploaded).toHaveLength(1);
    expect(remote.uploaded[0]).not.toContain(PASSWORD);
    expect(remote.uploaded[0]).toBe(FILE);
  });

  it('master password fields: the browser must not offer to save them (unlock and create)', async () => {
    const check = () => {
      const inputs = [...container.querySelectorAll<HTMLInputElement>('input[type=password]')];
      expect(inputs.length).toBeGreaterThan(0);
      for (const i of inputs) {
        expect(i.getAttribute('autocomplete')).toBe('off');
        expect(i.getAttribute('spellcheck')).toBe('false');
        expect(i.getAttribute('translate')).toBe('no');
        expect(i.hasAttribute('data-1p-ignore')).toBe(true);
        expect(i.getAttribute('data-lpignore')).toBe('true');
      }
      expect(container.querySelectorAll('input:not([type=password]):not([type=checkbox])')).toHaveLength(0);
      const form = container.querySelector('form')!;
      expect(form.hasAttribute('action') || form.hasAttribute('method')).toBe(false);
      expect(text()).toContain(strings.noSavePasswordHint);
    };
    await signIn({ auth: okAuth(), remote: fakeRemote(FILE), vaults: fakeVaults() });
    check();
    act(() => root.unmount());
    root = createRoot(container);
    await signIn({ auth: okAuth(), remote: fakeRemote(null), vaults: fakeVaults() });
    check();
  });

  it('lock: drops the vault and returns to the unlock screen', async () => {
    await signIn({ auth: okAuth(), remote: fakeRemote(FILE), vaults: fakeVaults() });
    type(field(0), PASSWORD);
    act(() => button(strings.open).click());
    await flush();
    act(() => container.querySelector<HTMLButtonElement>('button.lock')!.click());
    await flush();
    expect((stubVault as unknown as { lock: ReturnType<typeof vi.fn> }).lock).toHaveBeenCalled();
    expect(text()).toContain('Найдено хранилище в Google Drive');
    expect(container.querySelector('.vault-screen')).toBeNull();
  });
});
