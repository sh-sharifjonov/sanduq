// @vitest-environment jsdom
// «Прошлые версии»: list states, read-only view, bringing entries back, repairing a broken Drive file (SYNC.md, UI.md §5.15).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { VaultFormatError, WrongPasswordError, type Vault } from 'sanduq-core/src/sanduq';
import type { VersionItem } from 'sanduq-core/src/restore';
import type { RemoteFileInfo, RemoteVersion, VersionOpen } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { App } from '../src/App';
import type { VaultSession } from '../src/main/Rotation';
import { SyncBanner, type SyncView } from '../src/main/SyncStatus';
import { VersionsDialog, type VersionsPort } from '../src/main/Versions';
import { SettingsDialog } from '../src/SettingsPage';
import { DEFAULT_SETTINGS } from '../src/settings';
import { strings } from '../src/strings';
import { SyncController } from '../src/sync/SyncController';
import type { FlowDeps } from '../src/VaultFlow';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { entry, fakeVault, rotationStubs } from './fakeVault';
import { fakeEngine, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const text = () => container.textContent ?? '';
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const click = async (el: Element) => { act(() => void (el as HTMLElement).click()); await flush(); };
const type = (el: Element | null, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
  el!.dispatchEvent(new Event('input', { bubbles: true }));
});
const pw = () => container.querySelector('input[type=password]');

const version = (id: string, day: number, current = false): RemoteVersion => ({ id, fileId: 'f1', current, modifiedTime: new Date(2026, 11, day, 12, 30).getTime() });
const NOW = version('r3', 30, true), OLD = version('r2', 20), OLDER = version('r1', 10);
const row = (v: RemoteVersion) => [...container.querySelectorAll('.ver-list button')]
  .find((b) => b.textContent!.startsWith(new Date(v.modifiedTime).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' }))) as HTMLButtonElement;

const ITEMS: VersionItem[] = [
  { entry: entry({ id: 's', title: 'Та же' }), state: 'same', fields: [], folder: [] },
  { entry: entry({ id: 'm', title: 'Почта', username: 'ann', password: 'S3cret!' }), state: 'missing', fields: [], folder: ['Работа'] },
  { entry: entry({ id: 'c', title: 'Банк' }), state: 'changed', fields: ['password', 'folder'], folder: [] },
];
function port(over: Partial<VersionsPort> = {}) {
  const vault = fakeVault([]) as unknown as Vault;
  let items = ITEMS;
  const p = {
    list: vi.fn(async () => ({ status: 'ok' as const, versions: [NOW, OLD, OLDER] })),
    open: vi.fn(async (_v: RemoteVersion, _pw?: string): Promise<VersionOpen> => ({ status: 'opened', vault, otherVault: false })),
    compare: vi.fn(() => items),
    restore: vi.fn(async (_v: Vault, ids: string[]) => {
      items = items.map((i) => (ids.includes(i.entry.id) ? { ...i, state: 'same' as const, fields: [] } : i));
      return ids.length;
    }),
    repair: vi.fn(async () => 'merged' as const),
    ...over,
  };
  return { p: p as unknown as { [K in keyof VersionsPort]: Mock<VersionsPort[K]> }, vault };
}
const show = async (p: VersionsPort, corrupted = false) => {
  act(() => root.render(<VersionsDialog port={p} corrupted={corrupted} onClose={() => {}} />));
  await flush();
};

describe('the list of versions', () => {
  it('newest first with dates; the current one is marked and cannot be opened', async () => {
    const { p } = port();
    await show(p);
    expect([...container.querySelectorAll('.ver-list button')]).toEqual([row(NOW), row(OLD), row(OLDER)]);
    expect(row(NOW).disabled).toBe(true);
    expect(row(NOW).textContent).toContain(strings.versionsCurrent);
    expect(row(OLD).disabled).toBe(false);
  });

  it('offline: says so and retries; no versions and no file have their own texts', async () => {
    const { p } = port();
    p.list.mockResolvedValueOnce({ status: 'offline' });
    await show(p);
    expect(text()).toContain(strings.versionOpenError.offline);
    p.list.mockResolvedValueOnce({ status: 'ok', versions: [NOW] });
    await click(btn(strings.retry));
    expect(text()).toContain(strings.versionsEmpty);
    act(() => root.render(null));
    p.list.mockResolvedValueOnce({ status: 'ok', versions: null });
    await show(p);
    expect(text()).toContain(strings.versionsNoFile);
  });

  it('a version that Drive has deleted or that is damaged: the reason is shown, the list stays', async () => {
    const { p } = port();
    await show(p);
    p.open.mockResolvedValueOnce({ status: 'gone' });
    await click(row(OLD));
    expect(text()).toContain(strings.versionOpenError.gone);
    p.open.mockResolvedValueOnce({ status: 'corrupted' });
    await click(row(OLDER));
    expect(text()).toContain(strings.versionOpenError.corrupted);
    expect(row(OLD)).toBeDefined();
  });

  it('asks for the old master password only when the vault keys do not fit', async () => {
    const { p } = port();
    await show(p);
    p.open.mockResolvedValueOnce({ status: 'needsPassword' });
    await click(row(OLD));
    expect(text()).toContain(strings.versionPwHint);
    type(pw(), 'wrong');
    p.open.mockResolvedValueOnce({ status: 'wrongPassword' });
    await click(btn(strings.open));
    expect(text()).toContain(strings.wrongPassword);
    expect((pw() as HTMLInputElement).value).toBe('');
    type(pw(), 'old password');
    await click(btn(strings.open));
    expect(p.open).toHaveBeenLastCalledWith(OLD, 'old password');
    expect(text()).toContain('Почта');
  });
});

describe('an opened version', () => {
  it('lists differences first, keeps the password hidden until asked, and is locked on leaving', async () => {
    const { p, vault } = port();
    await show(p);
    await click(row(OLD));
    const names = [...container.querySelectorAll('.ver-row button')].map((b) => b.firstChild!.textContent);
    expect(names).toEqual(['Почта', 'Банк', 'Та же']);
    expect(text()).toContain(strings.versionSummary(1, 1));
    await click(container.querySelector('.ver-row button')!);
    expect(text()).toContain('ann');
    expect(text()).toContain('Работа');
    expect(text()).not.toContain('S3cret!');
    await click(btn(strings.showPassword));
    expect(text()).toContain('S3cret!');
    expect(vault.lock).not.toHaveBeenCalled();
    await click(btn(strings.versionBack));
    expect(vault.lock).toHaveBeenCalled();
    expect(p.restore).not.toHaveBeenCalled();
  });

  it('closing the dialog (also by the auto-lock) locks it, even when the version arrives later', async () => {
    const { p, vault } = port();
    let answer!: (r: VersionOpen) => void;
    p.open.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await show(p);
    act(() => row(OLD).click());
    act(() => root.render(null));
    answer({ status: 'opened', vault, otherVault: false });
    await flush();
    expect(vault.lock).toHaveBeenCalledTimes(1);
  });

  it('deleted entries come back at once; replacing current values asks first', async () => {
    const { p, vault } = port();
    await show(p);
    await click(row(OLD));
    expect(btn(strings.versionRestore(0)).disabled).toBe(true);
    await click(container.querySelector(`input[aria-label="${strings.versionSelect('Почта')}"]`)!);
    await click(btn(strings.versionRestore(1)));
    expect(p.restore).toHaveBeenCalledWith(vault, ['m']);
    expect(text()).toContain(strings.versionRestored(1));

    await click(btn(strings.versionRestoreAll(1)));
    expect(p.restore).toHaveBeenCalledTimes(1);
    expect(text()).toContain(strings.versionConfirmText(1));
    await click(btn(strings.versionConfirmYes));
    expect(p.restore).toHaveBeenLastCalledWith(vault, ['c']);
    expect(text()).toContain(strings.versionSummary(0, 0));
  });

  it('a failed save is reported', async () => {
    const { p } = port({ restore: vi.fn(async () => { throw new Error('disk'); }) });
    await show(p);
    await click(row(OLD));
    await click(container.querySelector(`input[aria-label="${strings.versionSelect('Почта')}"]`)!);
    await click(btn(strings.versionRestore(1)));
    expect(container.querySelector('[role=alert]')?.textContent).toBe(strings.versionRestoreFailed);
  });
});

describe('a broken Drive file', () => {
  const view = (p: VersionsPort, problem: 'remoteCorrupted' | null): SyncView => ({
    state: { indicator: problem ? 'problem' : 'synced', problem, lastSyncedAt: null, popupBlocked: false } as SyncView['state'],
    retry: () => {}, reconnect: () => {}, versions: p,
  });

  it('banner → versions → repair only after the confirmation; the result stays after the banner is gone', async () => {
    const { p } = port();
    act(() => root.render(<SyncBanner sync={view(p, 'remoteCorrupted')} />));
    await click(btn(strings.versionsPick));
    await click(btn(strings.repairRun));
    expect(p.repair).not.toHaveBeenCalled();
    expect(text()).toContain(strings.repairConfirm);
    await click(btn(strings.repairYes));
    expect(p.repair).toHaveBeenCalledTimes(1);
    act(() => root.render(<SyncBanner sync={view(p, null)} />));
    expect(text()).toContain(strings.repairDone);
    expect(text()).not.toContain(strings.bannerCorrupted);
  });

  it('a readable Drive file: no repair is offered; refusals are explained', async () => {
    const { p } = port();
    await show(p);
    expect(btn(strings.repairRun)).toBeUndefined();
    p.repair.mockResolvedValueOnce('needsPassword');
    await show(p, true);
    await click(btn(strings.repairRun));
    await click(btn(strings.repairYes));
    expect(text()).toContain(strings.repairErrors.needsPassword);
  });

  it('SyncController.repairRemote: success clears the problem; a changed file starts an ordinary sync', async () => {
    vi.useFakeTimers();
    const engine = fakeEngine({ status: 'remoteCorrupted' });
    const changed = vi.fn();
    const c = new SyncController(engine, null);
    c.start({} as Vault, changed);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.getSnapshot().problem).toBe('remoteCorrupted');
    engine.repairRemote.mockRejectedValueOnce(new Error('x'));
    expect(await c.repairRemote()).toBeNull();
    expect(c.getSnapshot().problem).toBe('remoteCorrupted');
    engine.repairRemote.mockResolvedValueOnce({ status: 'merged' });
    expect(await c.repairRemote()).toBe('merged');
    expect(c.getSnapshot()).toMatchObject({ indicator: 'merged', problem: null });
    expect(changed).toHaveBeenCalledTimes(1);
    const syncs = engine.sync.mock.calls.length;
    engine.repairRemote.mockResolvedValueOnce({ status: 'remoteChanged' });
    await c.repairRemote();
    expect(engine.sync.mock.calls.length).toBe(syncs + 1);
    c.stop();
  });
});

describe('Settings', () => {
  const session = (versions?: VersionsPort) => ({ hasRecoveryCode: true, drive: versions !== undefined, versions, oldRevisions: async () => null, deleteOldRevisions: async () => undefined }) as unknown as VaultSession;
  const openSync = async (s: VaultSession) => {
    act(() => root.render(<SettingsDialog settings={DEFAULT_SETTINGS} onChange={() => {}} session={s} onClose={() => {}} />));
    await click([...container.querySelectorAll('[role=tab]')].find((t) => t.textContent === strings.settingsSync)!);
  };
  it('the row opens the versions; without Drive there is no row', async () => {
    const { p } = port();
    await openSync(session(p));
    await click(btn(strings.versionsShow));
    expect(row(OLD)).toBeDefined();
    await openSync(session());
    expect(btn(strings.versionsShow)).toBeUndefined();
  });
});

describe('unlock: the Drive file is broken and there is no local copy', () => {
  const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: 1 };
  const app = async (json: string, over: Partial<FlowDeps> = {}) => {
    const old = fakeVault([entry({ id: 'a', title: 'Из прошлой версии' })]) as unknown as Vault;
    const vaults: VaultService = {
      ...rotationStubs, create: vi.fn(),
      open: vi.fn(async (_json: string, password: string) => { if (password !== 'good password') throw new VaultOpenError('format'); return old; }),
    };
    const engine = fakeEngine();
    engine.listVersions.mockResolvedValue({ status: 'ok', versions: [NOW, OLD] });
    engine.openVersion.mockImplementation(async (_v, _ver, password, _s, open) => {
      if (password === undefined) return { status: 'needsPassword' };
      try { return { status: 'opened', vault: await open!('OLD', password), otherVault: false }; } catch (e) {
        expect(e).not.toBeInstanceOf(WrongPasswordError);
        expect(e).toBeInstanceOf(VaultFormatError);
        return { status: 'corrupted' };
      }
    });
    const deps: FlowDeps = {
      auth: { signIn: async () => {}, cancel: () => {} }, vaults, engine, local: memoryLocal(), generate: () => 'g',
      remote: { getInfo: async () => info, download: async () => ({ json, info }), upload: async () => info }, ...over,
    };
    act(() => root.render(<App deps={deps} />));
    await flush();
    if (btn(strings.signIn)) await click(btn(strings.signIn));
    type(pw(), 'any password');
    await click(btn(strings.open));
    return { engine, old };
  };

  it('opens a past version with its password, keeps it as an unsent copy and never touches Drive', async () => {
    const { engine, old } = await app('BROKEN');
    expect(text()).toContain(strings.driveCorrupted);
    await click(btn(strings.versionsPick));
    await click(row(OLD));
    type(pw(), 'good password');
    await click(btn(strings.open));
    await flush();
    expect(engine.adoptVersion).toHaveBeenCalledWith(old, OLD);
    expect(engine.repairRemote).not.toHaveBeenCalled();
    expect(engine.overwriteRemote).not.toHaveBeenCalled();
    expect(text()).toContain('Из прошлой версии');
  });

  it('a file of a newer format, or a broken local copy: not offered', async () => {
    await app('{"format":"sanduq","version":99}');
    expect(btn(strings.versionsPick)).toBeUndefined();
    act(() => root.render(null));
    const local = memoryLocal();
    await local.write('BROKEN-LOCAL');
    await app('DRIVE', { local });
    expect(text()).toContain(strings.openFailed);
    expect(btn(strings.versionsPick)).toBeUndefined();
  });
});
