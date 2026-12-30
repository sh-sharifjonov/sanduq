// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EMPTY_SYNC_STATE } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainScreen } from '../src/main/MainScreen';
import type { DesktopMenuBridge, NativeMenuState } from '../src/main/desktopMenu';
import { strings } from '../src/strings';
import { ElectronLocalStorage, type DesktopVaultFile } from '../src/sync/electronLocalStorage';
import { entry, fakeVault } from './fakeVault';
import { memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeFile(initial: { vault?: string; state?: string } = {}) {
  const disk = { vault: initial.vault ?? null as string | null, state: initial.state ?? null as string | null };
  const bridge = {
    read: vi.fn(async () => disk.vault),
    write: vi.fn(async (j: string) => void (disk.vault = j)),
    readState: vi.fn(async () => disk.state),
    writeState: vi.fn(async (j: string) => void (disk.state = j)),
    open: vi.fn(async () => true),
    saveAs: vi.fn(async () => true),
    path: vi.fn(async () => 'C:\\Users\\me\\Documents\\Sanduq\\vault.sanduq'),
  } satisfies DesktopVaultFile;
  return { disk, bridge };
}

describe('ElectronLocalStorage', () => {
  it('reads and writes the vault and sync state through the file bridge', async () => {
    const { disk, bridge } = fakeFile();
    const s = new ElectronLocalStorage(bridge);
    expect(await s.read()).toBeNull();
    expect(await s.readState()).toEqual(EMPTY_SYNC_STATE);
    await s.write('VAULT');
    await s.writeState({ remoteFileId: 'f', lastSyncedVersion: 3, lastSyncedAt: null, dirty: true });
    expect(disk.vault).toBe('VAULT');
    expect(await s.readState()).toMatchObject({ remoteFileId: 'f', lastSyncedVersion: 3, dirty: true });
    expect(await s.read()).toBe('VAULT');
  });

  it('the rotation marker (no secrets) survives a restart; a garbled one is dropped', async () => {
    const { disk, bridge } = fakeFile();
    const s = new ElectronLocalStorage(bridge);
    await s.writeState({ remoteFileId: 'f', lastSyncedVersion: 3, lastSyncedAt: null, dirty: true, rotation: { uploadedAt: 5000, purge: false } });
    expect((await new ElectronLocalStorage(bridge).readState()).rotation).toEqual({ uploadedAt: 5000, purge: false });
    disk.state = JSON.stringify({ remoteFileId: 'f', dirty: false, rotation: { uploadedAt: 'x' } });
    expect((await new ElectronLocalStorage(bridge).readState()).rotation).toBeUndefined();
  });

  it('a failed write reaches the caller', async () => {
    const { bridge } = fakeFile();
    bridge.write.mockRejectedValue(new Error('disk full'));
    await expect(new ElectronLocalStorage(bridge).write('x')).rejects.toThrow('disk full');
  });

  it('migrates the old IndexedDB copy into the file once, when the file does not exist', async () => {
    const { disk, bridge } = fakeFile();
    const legacy = memoryLocal();
    await legacy.write('OLD');
    await legacy.writeState({ remoteFileId: 'f', lastSyncedVersion: 2, lastSyncedAt: null, dirty: true });
    const s = new ElectronLocalStorage(bridge, legacy);
    expect(await s.read()).toBe('OLD');
    expect(disk.vault).toBe('OLD');
    expect(await s.readState()).toMatchObject({ remoteFileId: 'f', dirty: true });
    await s.write('NEW');
    expect(await s.read()).toBe('NEW'); // the file is the source of truth now; legacy never overwrites
    expect(await legacy.read()).toBe('OLD'); // and IndexedDB data is not deleted
  });

  it('does not touch an existing file', async () => {
    const { bridge } = fakeFile({ vault: 'FILE' });
    const legacy = memoryLocal();
    await legacy.write('OLD');
    expect(await new ElectronLocalStorage(bridge, legacy).read()).toBe('FILE');
    expect(bridge.write).not.toHaveBeenCalled();
  });
});

describe('File menu with a vault file', () => {
  let container: HTMLDivElement;
  let root: Root;
  let states: NativeMenuState[];
  let command: (id: string) => void;
  const menu: DesktopMenuBridge = { setState: (s) => void states.push(s), onCommand: (cb) => { command = cb; return () => {}; } };
  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    states = [];
    window.localStorage.clear();
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete window.sanduqDesktop;
  });
  const mount = (file?: Parameters<typeof MainScreen>[0]['file']) => {
    window.sanduqDesktop = { menu };
    act(() => root.render(<MainScreen vault={fakeVault([entry({ id: 'a', title: 'Почта' })])} onLock={() => {}} generate={() => 'x'} file={file} />));
  };
  const ids = () => states.at(-1)!.flatMap((m) => m.items.map((i) => i.id));

  it('has no file items without a file', () => {
    mount();
    expect(ids()).not.toContain('openFile');
  });

  it('shows the items, the file name with the full path in the tooltip, and runs the commands', async () => {
    const open = vi.fn(async () => {});
    const saveAs = vi.fn(async () => {});
    mount({ path: 'C:\\Users\\me\\Documents\\Sanduq\\vault.sanduq', open, saveAs });
    expect(ids()).toEqual(expect.arrayContaining(['openFile', 'saveAs']));
    const label = states.at(-1)![0]!.items.find((i) => i.id === 'openFile')!.label;
    expect(label).toBe(`${strings.openFile}…`);
    const span = container.querySelector<HTMLElement>('.vault-file')!;
    expect(span.textContent).toBe('vault.sanduq');
    expect(span.title).toBe('C:\\Users\\me\\Documents\\Sanduq\\vault.sanduq');
    await act(async () => command('openFile'));
    await act(async () => command('saveAs'));
    expect(open).toHaveBeenCalledOnce();
    expect(saveAs).toHaveBeenCalledOnce();
  });

  it('a failing file operation shows the notice instead of failing silently', async () => {
    mount({ path: '/h/v.sanduq', open: async () => { throw new Error('boom'); }, saveAs: async () => {} });
    await act(async () => command('openFile'));
    expect(container.textContent).toContain(strings.noVaultFile);
  });
});
