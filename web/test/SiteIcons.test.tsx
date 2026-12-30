// @vitest-environment jsdom
// Site icons (ADR 0010): Electron loads them through main, a browser only shows the saved ones.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { entry, fakeVault, rotationStubs } from './fakeVault';
import { fakeEngine, memoryKv, memoryLocal } from './syncFakes';
import vectors from '../../test-vectors/icons.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ICON = vectors.icons[0]!.icon;
const PNG = new Uint8Array(Buffer.from(ICON, 'base64'));

/** The icon half of the core Vault on top of the UI fake (the rules themselves: packages/core/test/icons.ts). */
function vaultWithSite(icon = '') {
  const e = entry({ id: 'a', title: 'GitHub', url: 'https://github.com', icon });
  let asked = icon !== '';
  return Object.assign(fakeVault([e]), {
    isLocked: false,
    iconHosts: () => (asked ? [] : ['github.com']),
    setIcon: (_h: string, png: Uint8Array | null) => { asked = true; e.icon = png ? Buffer.from(png).toString('base64') : ''; },
  }) as unknown as Vault;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => { container = document.body.appendChild(document.createElement('div')); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); window.location.hash = ''; delete (window as { sanduqDesktop?: unknown }).sanduqDesktop; });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function open(vault: Vault, settings = '{}') {
  const local = memoryLocal();
  await local.write('FILE');
  const kv = memoryKv();
  kv.data.set('settings', settings);
  const engine = fakeEngine();
  const deps: FlowDeps = { auth: null, remote: { getInfo: async () => null, download: vi.fn(), upload: vi.fn() }, local, engine, generate: () => 'x', offlineFirst: true,
    vaults: { ...rotationStubs, create: vi.fn(), open: async () => vault } };
  act(() => root.render(<App deps={deps} settingsKv={kv} />));
  await flush();
  const input = container.querySelector('input[type=password]') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'correct horse battery');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => input.form!.requestSubmit());
  await flush();
  await flush();
  return { engine, kv };
}
const src = () => container.querySelector('.krow .av img')?.getAttribute('src');

describe('site icons', () => {
  it('Electron: loaded after unlock, shown in the row, saved once', async () => {
    const siteIcon = vi.fn(async () => PNG);
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { siteIcon };
    const { engine } = await open(vaultWithSite());
    expect(siteIcon.mock.calls).toEqual([['github.com']]);
    expect(src()).toBe(`data:image/png;base64,${ICON}`);
    expect(engine.saveLocal).toHaveBeenCalledTimes(1);
  });

  it('Electron, switched off: no request; the switch in Settings turns it on after «Сохранить»', async () => {
    const siteIcon = vi.fn(async () => PNG);
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { siteIcon };
    await open(vaultWithSite(), '{"siteIcons":false}');
    expect(siteIcon).not.toHaveBeenCalled();
    expect(container.querySelector('.krow .av')?.textContent).toBe('G');
    act(() => { window.location.hash = '#/settings'; window.dispatchEvent(new Event('hashchange')); });
    const toggle = container.querySelector(`[aria-label="${strings.settingsSiteIcons}"]`) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(container.textContent).toContain(strings.settingsSiteIconsHint);
    act(() => toggle.click());
    act(() => (container.querySelector('.sdlg-head .primary') as HTMLButtonElement).click());
    await flush();
    expect(siteIcon).toHaveBeenCalledTimes(1);
  });

  it('browser: shows the saved icon, asks for nothing and has no switch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { engine } = await open(vaultWithSite(ICON));
    expect(src()).toBe(`data:image/png;base64,${ICON}`);
    act(() => { window.location.hash = '#/settings'; window.dispatchEvent(new Event('hashchange')); });
    expect(container.querySelector(`[aria-label="${strings.settingsSiteIcons}"]`)).toBeNull();
    expect(engine.saveLocal).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
