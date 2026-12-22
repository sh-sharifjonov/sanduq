// @vitest-environment jsdom
// Emergency kit, rotation dialogs, «Забыли пароль?», Settings rows and Drive revisions (ADR 0008, decisions 1, 3, 4, 6, 11).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Vault } from 'sanduq-core/src/sanduq';
import type { RemoteFileInfo, RemoteVaultStorage } from 'sanduq-sync/src/syncTypes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { RecoveryKit } from '../src/main/RecoveryKit';
import { RotationDialog, type RotationMode, type VaultSession } from '../src/main/Rotation';
import { SettingsDialog } from '../src/SettingsPage';
import { DEFAULT_SETTINGS } from '../src/settings';
import { strings } from '../src/strings';
import type { FlowDeps } from '../src/VaultFlow';
import { VaultOpenError, type VaultService } from '../src/vault/vaultService';
import { TEST_CODE, fakeVault } from './fakeVault';
import { fakeEngine, memoryLocal } from './syncFakes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'another long password';
const LAST_GROUP = TEST_CODE.split('-')[4]!;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const text = () => container.textContent ?? '';
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const btn = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const click = (el: Element) => act(() => void (el as HTMLElement).click());
const type = (el: Element | null, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, value);
  el!.dispatchEvent(new Event('input', { bubbles: true }));
});
const pw = (n: number) => container.querySelectorAll('input[type=password]')[n] ?? null;
const labelled = (label: string) =>
  [...container.querySelectorAll('label')].find((l) => l.textContent?.includes(label))!.querySelector('input')!;
const stub = fakeVault([]) as unknown as Vault;

function fakeSession(over: Partial<VaultSession> = {}): VaultSession & { rotate: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn> } {
  const next = fakeVault([]) as unknown as Vault;
  return {
    hasRecoveryCode: false,
    drive: true,
    newCode: async () => TEST_CODE,
    rotate: vi.fn(async () => next),
    commit: vi.fn(async () => undefined),
    oldRevisions: async () => null,
    deleteOldRevisions: async () => undefined,
    ...over,
  } as never;
}

describe('RecoveryKit', () => {
  const kit = (onConfirm = vi.fn()) => act(() => root.render(<RecoveryKit code={TEST_CODE} onConfirm={onConfirm} onCancel={() => {}} />));

  it('shows the code in five groups, offers print and no copy button', () => {
    kit();
    const groups = [...container.querySelectorAll('[data-testid=kit-code] span')].map((s) => s.textContent);
    expect(groups).toEqual(TEST_CODE.split('-'));
    expect(btn(strings.kitPrint)).toBeDefined();
    expect([...container.querySelectorAll('button')].map((b) => b.textContent?.toLowerCase()).filter((t) => /копир|copy/.test(t ?? ''))).toEqual([]);
  });

  it('print goes through window.print', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    kit();
    click(btn(strings.kitPrint));
    expect(print).toHaveBeenCalled();
  });

  it('confirms only by typing the last group (case and look-alikes forgiven)', () => {
    const onConfirm = vi.fn();
    kit(onConfirm);
    expect(btn(strings.kitContinue).disabled).toBe(true);
    const input = container.querySelector('input')!;
    type(input, 'WRONG');
    expect(btn(strings.kitContinue).disabled).toBe(true);
    expect(text()).toContain(strings.kitConfirmWrong);
    type(input, LAST_GROUP.toLowerCase().replace(/0/g, 'o'));
    expect(btn(strings.kitContinue).disabled).toBe(false);
    click(btn(strings.kitContinue));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('RotationDialog', () => {
  const open = (mode: RotationMode, session: VaultSession) => act(() => root.render(<RotationDialog mode={mode} session={session} onClose={() => {}} />));
  const confirmKit = async () => {
    type(container.querySelector('.kit input'), LAST_GROUP);
    click(btn(strings.kitContinue));
    await flush();
  };

  it('create code: rotates with a new code, shows the kit, persists only after the kit is confirmed; the revisions box is on', async () => {
    const session = fakeSession();
    open('create', session);
    expect(labelled(strings.rotPurgeLabel).checked).toBe(true);
    expect(text()).toContain(strings.rotPurgeHint);
    type(pw(0), PASSWORD);
    click(btn(strings.rotSubmit));
    await flush();
    expect(session.rotate).toHaveBeenCalledWith({ password: PASSWORD, newPassword: PASSWORD, recoveryCode: TEST_CODE, confirmCode: undefined });
    expect(container.querySelector('[data-testid=kit-code]')?.textContent).toBe(TEST_CODE.replace(/-/g, ''));
    expect(container.querySelector('.modal')?.classList.contains('wide')).toBe(true); // two columns: the small dialog width squeezed the code
    expect(session.commit).not.toHaveBeenCalled();
    await confirmKit();
    expect(session.commit).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('no Drive connected (Electron, local file only): no revisions box', () => {
    open('new', fakeSession({ drive: false }));
    expect(text()).not.toContain(strings.rotPurgeLabel);
  });

  it('unticking «Удалить старые версии» is passed to commit', async () => {
    const session = fakeSession();
    open('new', session);
    click(labelled(strings.rotPurgeLabel));
    type(pw(0), PASSWORD);
    click(btn(strings.rotSubmit));
    await flush();
    await confirmKit();
    expect(session.commit).toHaveBeenCalledWith(expect.anything(), false);
  });

  it('closing the kit without confirming drops the rotated vault: nothing is persisted', async () => {
    const session = fakeSession();
    open('create', session);
    type(pw(0), PASSWORD);
    click(btn(strings.rotSubmit));
    await flush();
    const next = await session.rotate.mock.results[0]!.value as Vault;
    click(btn(strings.kitDiscard));
    expect(session.commit).not.toHaveBeenCalled();
    expect(next.lock).toHaveBeenCalled();
  });

  it('remove code: rotates with a null code, no kit, commits at once', async () => {
    const session = fakeSession({ hasRecoveryCode: true });
    open('remove', session);
    type(pw(0), PASSWORD);
    click(btn(strings.rotSubmit));
    await flush();
    expect(session.rotate).toHaveBeenCalledWith({ password: PASSWORD, newPassword: PASSWORD, recoveryCode: null, confirmCode: undefined });
    expect(session.commit).toHaveBeenCalledTimes(1);
  });

  it('change password with the code: the code is retyped and verified (confirmCode), kept, no new kit', async () => {
    const session = fakeSession({ hasRecoveryCode: true });
    open('change', session);
    expect(btn(strings.rotSubmit).disabled).toBe(true);
    type(pw(0), PASSWORD);
    type(pw(1), NEW_PASSWORD);
    type(pw(2), NEW_PASSWORD);
    type(container.querySelector('fieldset input[type=text], fieldset input:not([type])'), 'abcde fghjk mnpqr stvwx yz012');
    click(btn(strings.rotSubmit));
    await flush();
    expect(session.rotate).toHaveBeenCalledWith({ password: PASSWORD, newPassword: NEW_PASSWORD, recoveryCode: 'ABCDEFGHJKMNPQRSTVWXYZ012', confirmCode: 'ABCDEFGHJKMNPQRSTVWXYZ012' });
    expect(session.commit).toHaveBeenCalledTimes(1);
  });

  it('change password without the code: a new code, a new kit', async () => {
    const session = fakeSession({ hasRecoveryCode: true });
    open('change', session);
    type(pw(0), PASSWORD);
    type(pw(1), NEW_PASSWORD);
    type(pw(2), NEW_PASSWORD);
    click(container.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!);
    click(btn(strings.rotSubmit));
    await flush();
    expect(session.rotate).toHaveBeenCalledWith({ password: PASSWORD, newPassword: NEW_PASSWORD, recoveryCode: TEST_CODE, confirmCode: undefined });
    expect(container.querySelector('[data-testid=kit-code]')).not.toBeNull();
    expect(session.commit).not.toHaveBeenCalled();
  });

  it('change password needs 12+ characters and a matching repeat', () => {
    open('change', fakeSession());
    type(pw(0), PASSWORD);
    type(pw(1), 'short');
    type(pw(2), 'short');
    expect(btn(strings.rotSubmit).disabled).toBe(true);
    type(pw(1), NEW_PASSWORD);
    type(pw(2), NEW_PASSWORD + 'x');
    expect(btn(strings.rotSubmit).disabled).toBe(true);
    type(pw(2), NEW_PASSWORD);
    expect(btn(strings.rotSubmit).disabled).toBe(false);
  });

  it('wrong password / wrong code / a malformed code are reported and nothing is committed', async () => {
    const session = fakeSession({ hasRecoveryCode: true });
    session.rotate.mockRejectedValueOnce(new VaultOpenError('wrong-password')).mockRejectedValueOnce(new VaultOpenError('wrong-code'));
    open('change', session);
    const fill = () => { type(pw(0), PASSWORD); type(pw(1), NEW_PASSWORD); type(pw(2), NEW_PASSWORD); type(container.querySelector('fieldset input:not([type=radio])'), TEST_CODE); };
    fill();
    click(btn(strings.rotSubmit));
    await flush();
    expect(text()).toContain(strings.wrongPassword);
    fill();
    click(btn(strings.rotSubmit));
    await flush();
    expect(text()).toContain(strings.wrongRecoveryCode);
    fill();
    type(container.querySelector('fieldset input:not([type=radio])'), 'junk');
    click(btn(strings.rotSubmit));
    await flush();
    expect(text()).toContain(strings.wrongRecoveryCode);
    expect(session.rotate).toHaveBeenCalledTimes(2); // junk never reached the worker
    expect(session.commit).not.toHaveBeenCalled();
  });

  it('the fields are cleared after the attempt', async () => {
    const session = fakeSession();
    session.rotate.mockRejectedValueOnce(new VaultOpenError('wrong-password'));
    open('create', session);
    type(pw(0), PASSWORD);
    click(btn(strings.rotSubmit));
    await flush();
    expect((pw(0) as HTMLInputElement).value).toBe('');
  });
});

describe('Settings', () => {
  const settings = (session: VaultSession | null) =>
    act(() => root.render(<SettingsDialog settings={DEFAULT_SETTINGS} onChange={() => {}} session={session} onClose={() => {}} />));
  const tab = (label: string) => click([...container.querySelectorAll('[role=tab]')].find((t) => t.textContent === label)!);

  it('no code: the reminder and «Создать код…»; with a code: «Новый код…» and «Удалить код…»', () => {
    settings(fakeSession({ hasRecoveryCode: false }));
    expect(text()).toContain(strings.kitReminder);
    expect(btn(strings.kitCreate)).toBeDefined();
    settings(fakeSession({ hasRecoveryCode: true }));
    expect(text()).not.toContain(strings.kitReminder);
    expect(btn(strings.kitNew)).toBeDefined();
    expect(btn(strings.kitRemove)).toBeDefined();
  });

  it('locked: no vault rows', () => {
    settings(null);
    expect(container.querySelector('[role=dialog][aria-label]')).not.toBeNull();
    expect(btn(strings.changePassword)).toBeUndefined();
    expect(text()).not.toContain(strings.kitReminder);
  });

  it('«Сменить мастер-пароль…» opens the rotation dialog over Settings', () => {
    settings(fakeSession());
    click(btn(strings.changePassword));
    expect(container.querySelector(`[aria-label="${strings.rotTitleChange}"]`)).not.toBeNull();
  });

  it('old revisions: count and date, «Удалить сейчас» deletes them; none left: no row', async () => {
    const until = Date.UTC(2027, 0, 20);
    const deleteOldRevisions = vi.fn(async () => undefined);
    settings(fakeSession({ oldRevisions: async () => ({ count: 3, until }), deleteOldRevisions }));
    await flush();
    tab(strings.settingsSync);
    expect(text()).toContain(strings.oldRevisions(3, new Date(until).toLocaleDateString('ru-RU')));
    expect(strings.oldRevisions(3, 'X')).toBe('В Drive 3 версии до смены пароля, Google удалит их сам до X');
    click(btn(strings.deleteNow));
    await flush();
    expect(deleteOldRevisions).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain(strings.deleteNow);
  });

  it('a failed deletion keeps the row and says so', async () => {
    settings(fakeSession({ oldRevisions: async () => ({ count: 1, until: Date.now() }), deleteOldRevisions: () => Promise.reject(new Error('offline')) }));
    await flush();
    tab(strings.settingsSync);
    click(btn(strings.deleteNow));
    await flush();
    expect(text()).toContain(strings.deleteNowFailed);
    expect(btn(strings.deleteNow).disabled).toBe(false);
  });

  it('plural forms of «версий»', () => {
    expect(strings.oldRevisions(1, 'X')).toContain('1 версия');
    expect(strings.oldRevisions(5, 'X')).toContain('5 версий');
    expect(strings.oldRevisions(22, 'X')).toContain('22 версии');
  });
});

// ---- the unlock / create flows through App ----
const FILE = 'encrypted-file';
function fakeRemote(file: string | null): RemoteVaultStorage & { uploaded: string[] } {
  const info: RemoteFileInfo = { fileId: 'f1', version: 1, modifiedTime: Date.UTC(2026, 10, 26) };
  const uploaded: string[] = [];
  return { uploaded, getInfo: async () => (file === null ? null : info), download: async () => ({ json: file ?? '', info }), upload: async (json) => { uploaded.push(json); return info; } };
}
function deps(remote: RemoteVaultStorage, vaults: Partial<VaultService> = {}) {
  const engine = fakeEngine();
  const d: FlowDeps = {
    auth: { signIn: () => Promise.resolve(), cancel: () => {} }, remote, local: memoryLocal(), engine, generate: () => 'generated',
    vaults: {
      newCode: async () => TEST_CODE,
      create: vi.fn(async () => ({ json: FILE, vault: stub })),
      open: async () => { throw new VaultOpenError('wrong-password'); },
      rotate: () => Promise.reject(new Error('unused')),
      recover: vi.fn(async () => ({ json: 'ROTATED', vault: stub })),
      ...vaults,
    },
  };
  return { d, engine };
}
async function start(d: FlowDeps) {
  act(() => root.render(<App deps={d} />));
  click(btn(strings.signIn));
  await flush();
}
const settle = async () => { await flush(); await flush(); };

describe('create with the emergency kit', () => {
  it('the kit is shown before anything is uploaded; confirming uploads the vault made with that code', async () => {
    const remote = fakeRemote(null);
    const { d } = deps(remote);
    await start(d);
    type(pw(0), PASSWORD);
    type(pw(1), PASSWORD);
    click(container.querySelector<HTMLInputElement>('input[type=checkbox]')!); // understood; the kit offer stays on
    expect(labelled(strings.kitCreateNow).checked).toBe(true);
    click(btn(strings.createVault));
    await settle();
    expect(d.vaults.create).toHaveBeenCalledWith(PASSWORD, TEST_CODE);
    expect(container.querySelector('[data-testid=kit-code]')?.textContent).toBe(TEST_CODE.replace(/-/g, ''));
    expect(remote.uploaded).toEqual([]);
    type(container.querySelector('.kit input'), LAST_GROUP);
    click(btn(strings.kitContinue));
    await settle();
    expect(remote.uploaded).toEqual([FILE]);
    expect(text()).toContain(strings.emptyVaultTitle);
  });

  it('cancelling the kit uploads nothing and returns to the form', async () => {
    const remote = fakeRemote(null);
    const { d } = deps(remote);
    await start(d);
    type(pw(0), PASSWORD);
    type(pw(1), PASSWORD);
    click(container.querySelector<HTMLInputElement>('input[type=checkbox]')!);
    click(btn(strings.createVault));
    await settle();
    click(btn(strings.kitDiscard));
    expect(remote.uploaded).toEqual([]);
    expect(text()).toContain(strings.createVault);
  });

  it('postponed: without the offer there is no recovery code and no kit', async () => {
    const remote = fakeRemote(null);
    const { d } = deps(remote);
    await start(d);
    type(pw(0), PASSWORD);
    type(pw(1), PASSWORD);
    container.querySelectorAll('input[type=checkbox]').forEach((c) => click(c));
    click(btn(strings.createVault));
    await settle();
    expect(d.vaults.create).toHaveBeenCalledWith(PASSWORD, null);
    expect(remote.uploaded).toEqual([FILE]);
  });
});

describe('«Забыли пароль?»', () => {
  const toRecover = async (vaults: Partial<VaultService> = {}) => {
    const r = deps(fakeRemote(FILE), vaults);
    await start(r.d);
    click(btn(strings.forgotPassword));
    return r;
  };
  const fill = (code = TEST_CODE) => {
    type(container.querySelector('input:not([type=password]):not([type=checkbox])'), code);
    type(pw(0), NEW_PASSWORD);
    type(pw(1), NEW_PASSWORD);
  };

  it('code + mandatory new password: rotates with a new code, shows the new kit, persists and opens only after confirming it', async () => {
    const { d, engine } = await toRecover();
    expect(text()).toContain(strings.recoverTitle);
    expect(btn(strings.recoverSubmit).disabled).toBe(true);
    fill('old-code');
    click(btn(strings.recoverSubmit));
    await settle();
    expect(d.vaults.recover).toHaveBeenCalledWith(FILE, 'old-code', NEW_PASSWORD, TEST_CODE);
    expect(container.querySelector('[data-testid=kit-code]')).not.toBeNull();
    expect(engine.saveRotated).not.toHaveBeenCalled();
    type(container.querySelector('.kit input'), LAST_GROUP);
    click(btn(strings.kitContinue));
    await settle();
    expect(engine.saveRotated).toHaveBeenCalledWith(stub, true);
    expect(text()).toContain(strings.emptyVaultTitle);
  });

  it('the revisions box is passed on', async () => {
    const { engine } = await toRecover();
    click(labelled(strings.rotPurgeLabel));
    fill();
    click(btn(strings.recoverSubmit));
    await settle();
    type(container.querySelector('.kit input'), LAST_GROUP);
    click(btn(strings.kitContinue));
    await settle();
    expect(engine.saveRotated).toHaveBeenCalledWith(stub, false);
  });

  it('wrong code, and a vault without a code, say so; nothing is persisted', async () => {
    const recover = vi.fn().mockRejectedValueOnce(new VaultOpenError('wrong-code')).mockRejectedValueOnce(new VaultOpenError('no-code'));
    const { engine } = await toRecover({ recover });
    fill();
    click(btn(strings.recoverSubmit));
    await settle();
    expect(text()).toContain(strings.wrongRecoveryCode);
    fill();
    click(btn(strings.recoverSubmit));
    await settle();
    expect(text()).toContain(strings.recoverNoCode);
    expect(engine.saveRotated).not.toHaveBeenCalled();
  });

  it('the new password must be 12+ characters and repeated', async () => {
    await toRecover();
    type(container.querySelector('input:not([type=password]):not([type=checkbox])'), TEST_CODE);
    type(pw(0), 'short');
    type(pw(1), 'short');
    expect(btn(strings.recoverSubmit).disabled).toBe(true);
  });

  it('«Назад» returns to the password prompt', async () => {
    await toRecover();
    click(btn(strings.recoverBack));
    expect(btn(strings.open)).toBeDefined();
  });
});

describe('Settings → local file (Electron)', () => {
  it('«Переместить…» moves the file and shows the new path; «Показать в папке» asks main', async () => {
    let where = 'C:\\Users\\me\\Documents\\Sanduq\\vault.sanduq';
    const reveal = vi.fn(async () => {});
    (window as { sanduqDesktop?: unknown }).sanduqDesktop = { vaultFile: { path: async () => where, reveal } };
    const moveFile = vi.fn(async () => { where = 'D:\\Safe\\vault.sanduq'; return true; });
    act(() => root.render(<SettingsDialog settings={DEFAULT_SETTINGS} onChange={() => {}} session={{ ...fakeSession({ hasRecoveryCode: true }), moveFile }} onClose={() => {}} />));
    click([...container.querySelectorAll('[role=tab]')].find((t) => t.textContent === strings.settingsSync)!);
    await flush();
    expect(text()).toContain('C:\\Users\\me\\Documents\\Sanduq\\vault.sanduq');
    click(btn(strings.settingsMoveFile)!);
    await flush();
    expect(moveFile).toHaveBeenCalledTimes(1);
    expect(text()).toContain('D:\\Safe\\vault.sanduq');
    click(btn(strings.settingsRevealFile)!);
    expect(reveal).toHaveBeenCalledTimes(1);
    delete (window as { sanduqDesktop?: unknown }).sanduqDesktop;
  });
});
