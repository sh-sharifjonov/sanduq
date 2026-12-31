// Триггеры синка, backoff при Offline, диалоги, блокировка. Движок и Google — фейки; время — jest fake timers.
import { SyncController, FOREGROUND_MIN_INTERVAL_MS, PERIODIC_SYNC_MS, SAVE_DEBOUNCE_MS } from '../src/sync/SyncController';
import type { RemoteVersion, SyncResult, SyncState, VersionList, VersionOpen } from '../../../packages/sync/src/syncTypes';
import type { SignInOutcome } from '../src/sync/GoogleAuth';
import type { Vault } from '../../../packages/core/src/sanduq';

type Listener = (s: string) => void;

function setup(onKeyChanged?: (v: Vault) => void) {
  const listeners = new Set<Listener>();
  const results: SyncResult[] = [];
  const engine = {
    sync: jest.fn(async (_v: Vault, _signal?: AbortSignal): Promise<SyncResult> => results.shift() ?? { status: 'upToDate' }),
    saveLocal: jest.fn(async (_v: Vault) => undefined),
    saveRotated: jest.fn(async (_v: Vault, _purge: boolean) => undefined),
    oldRevisions: jest.fn(async () => null),
    deleteOldRevisions: jest.fn(async () => undefined),
    mergeWithPassword: jest.fn(async (): Promise<SyncResult> => ({ status: 'merged' })),
    recreateRemote: jest.fn(async (): Promise<SyncResult> => ({ status: 'uploaded' })),
    overwriteRemote: jest.fn(async (_v: Vault, _s?: AbortSignal): Promise<SyncResult> => ({ status: 'uploaded' })),
    repairRemote: jest.fn(async (_v: Vault, _s?: AbortSignal): Promise<SyncResult> => ({ status: 'merged' })),
    listVersions: jest.fn(async (): Promise<VersionList> => ({ status: 'ok', versions: [] })),
    openVersion: jest.fn(async (_v: Vault | null, _version: RemoteVersion, _password?: string): Promise<VersionOpen> => ({ status: 'gone' })),
    getState: jest.fn(async (): Promise<SyncState> => ({ remoteFileId: null, lastSyncedVersion: null, lastSyncedAt: null, dirty: false })),
    discardLocalIfClean: jest.fn(async () => true),
  };
  const account = {
    configured: true, signedIn: true,
    isConfigured() { return this.configured; },
    isSignedIn() { return this.signedIn; },
    restore: jest.fn(async (): Promise<boolean> => account.signedIn),
    signIn: jest.fn(async (): Promise<SignInOutcome> => { account.signedIn = true; return { ok: true }; }),
    signOut: jest.fn(async () => { account.signedIn = false; }),
  };
  const remote = { getInfo: jest.fn(async () => null as null | { fileId: string; version: number; modifiedTime: number }) };
  const appState = {
    addEventListener: jest.fn((_t: 'change', l: Listener) => { listeners.add(l); return { remove: () => { listeners.delete(l); } }; }),
  };
  const ctl = new SyncController({ engine, remote, account, appState, now: () => Date.now(), onKeyChanged });
  const vault = { isLocked: false, keyId: 'kid-old' } as unknown as Vault;
  const onChanged = jest.fn();
  const emit = (s: string) => listeners.forEach((l) => l(s));
  const ui = () => ctl.useStatus.getState();
  /** Дать отработать микрозадачам (start() асинхронен). */
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return { ctl, engine, account, remote, appState, listeners, results, vault, onChanged, emit, ui, flush };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe('триггеры', () => {
  test('после разблокировки — один синк', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    expect(t.ui().indicator).toBe('synced');
  });

  test('после сохранения — через 2 с после ПОСЛЕДНЕГО сохранения (debounce)', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.sync.mockClear();

    await t.ctl.saveLocal(t.vault);
    jest.advanceTimersByTime(SAVE_DEBOUNCE_MS - 100);
    await t.ctl.saveLocal(t.vault);
    jest.advanceTimersByTime(SAVE_DEBOUNCE_MS - 100);
    expect(t.engine.sync).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    expect(t.engine.saveLocal).toHaveBeenCalledTimes(2);
  });

  test('ротация: отметка с purge уходит в движок, синк — тем же debounce', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.sync.mockClear();
    await t.ctl.saveRotated(t.vault, false);
    expect(t.engine.saveRotated).toHaveBeenCalledWith(t.vault, false);
    jest.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
  });

  test('сохранение работает и без входа в Google: локально — всегда, синк не запускается', async () => {
    const t = setup();
    t.account.signedIn = false;
    t.account.restore.mockResolvedValue(false);
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().indicator).toBe('signedOut');
    await t.ctl.saveLocal(t.vault);
    jest.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    await t.flush();
    expect(t.engine.saveLocal).toHaveBeenCalledTimes(1);
    expect(t.engine.sync).not.toHaveBeenCalled();
  });

  test('возврат в foreground — синк, но не чаще раза в 30 с', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.sync.mockClear();

    t.emit('background');
    t.emit('active');
    expect(t.engine.sync).not.toHaveBeenCalled();   // только что синкали

    jest.advanceTimersByTime(FOREGROUND_MIN_INTERVAL_MS);
    t.emit('active');
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
  });

  test('таймер раз в 5 минут', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.sync.mockClear();
    jest.advanceTimersByTime(PERIODIC_SYNC_MS);
    await t.flush();
    jest.advanceTimersByTime(PERIODIC_SYNC_MS);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  test('pull-to-refresh: refresh() запускает синк сразу и возвращает итог', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.results.push({ status: 'uploaded' });
    expect(await t.ctl.refresh()).toEqual({ status: 'uploaded' });
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  test('слияние сообщает UI: onChanged', async () => {
    const t = setup();
    t.results.push({ status: 'merged' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.onChanged).toHaveBeenCalledTimes(1);
  });

  test('время последнего синка из sync-state показывается сразу', async () => {
    const t = setup();
    t.engine.getState.mockResolvedValue({ remoteFileId: 'f', lastSyncedVersion: 1, lastSyncedAt: '2026-01-01T00:00:00.000Z', dirty: false });
    t.account.signedIn = false;
    t.account.restore.mockResolvedValue(false);
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().lastSyncedAt).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
  });
});

describe('настройка и вход', () => {
  test('без идентификаторов OAuth — индикатор notConfigured, синка нет', async () => {
    const t = setup();
    t.account.configured = false;
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().indicator).toBe('notConfigured');
    expect(t.engine.sync).not.toHaveBeenCalled();
  });

  test('при старте вход восстанавливается тихо, затем синк', async () => {
    const t = setup();
    t.account.signedIn = false;
    t.account.restore.mockImplementation(async () => { t.account.signedIn = true; return true; });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.account.restore).toHaveBeenCalled();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
  });

  test('разблокировали без сети: вход восстанавливается при следующем прогоне, без повторной разблокировки', async () => {
    const t = setup();
    t.account.signedIn = false;
    t.account.restore.mockResolvedValueOnce(false);
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().indicator).toBe('signedOut');
    t.account.restore.mockImplementation(async () => { t.account.signedIn = true; return true; });
    await t.ctl.refresh();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    expect(t.ui().indicator).toBe('synced');
  });

  test('signIn → синк; signOut → «не выполнен вход», текущий прогон отменён', async () => {
    const t = setup();
    t.account.signedIn = false;
    t.account.restore.mockResolvedValue(false);
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(await t.ctl.signIn()).toEqual({ ok: true });
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    await t.ctl.signOut();
    expect(t.ui().indicator).toBe('signedOut');
  });

  test('signInAndProbe: вход и проверка наличия файла в Drive', async () => {
    const t = setup();
    expect(await t.ctl.signInAndProbe()).toEqual({ ok: true, hasRemote: false });
    t.remote.getInfo.mockResolvedValueOnce({ fileId: 'f', version: 1, modifiedTime: 0 });
    expect(await t.ctl.signInAndProbe()).toEqual({ ok: true, hasRemote: true });
    t.account.signIn.mockResolvedValueOnce({ ok: false, reason: 'cancelled' } as never);
    expect(await t.ctl.signInAndProbe()).toEqual({ ok: false, reason: 'cancelled' });
    t.remote.getInfo.mockRejectedValueOnce(new Error('net'));
    expect(await t.ctl.signInAndProbe()).toEqual({ ok: false, reason: 'network' });
  });
});

describe('Offline: backoff', () => {
  test('повтор через retryAfterMs; любой иной итог снимает таймер', async () => {
    const t = setup();
    t.results.push({ status: 'offline', retryAfterMs: 5_000 }, { status: 'offline', retryAfterMs: 10_000 });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui()).toMatchObject({ indicator: 'offline', retryInMs: 5_000 });
    expect(t.engine.sync).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(4_999);
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
    expect(t.ui().retryInMs).toBe(10_000);

    jest.advanceTimersByTime(10_000);
    await t.flush();
    expect(t.ui()).toMatchObject({ indicator: 'synced', retryInMs: null });
    t.engine.sync.mockClear();
    jest.advanceTimersByTime(60_000);
    await t.flush();
    expect(t.engine.sync).not.toHaveBeenCalled();   // таймера повтора больше нет
  });
});

describe('статусы и диалоги', () => {
  test.each([
    ['authRequired', 'authRequired'], ['accessRevoked', 'accessRevoked'], ['remoteCorrupted', 'remoteCorrupted'],
    ['updateRequired', 'updateRequired'], ['differentVault', 'differentVault'],
  ] as const)('итог %s → индикатор %s', async (status, indicator) => {
    const t = setup();
    t.results.push({ status });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().indicator).toBe(indicator);
  });

  test('needsPassword → диалог; неверный пароль — диалог остаётся; верный — закрывается, vault обновлён', async () => {
    const t = setup();
    t.results.push({ status: 'needsPassword', remoteJson: 'REMOTE' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui()).toMatchObject({ indicator: 'needsPassword', passwordPrompt: true });

    t.engine.mergeWithPassword.mockResolvedValueOnce({ status: 'wrongPassword' });
    expect(await t.ctl.submitPassword('bad')).toEqual({ status: 'wrongPassword' });
    expect(t.ui()).toMatchObject({ passwordPrompt: true, passwordWrong: true, passwordBusy: false });

    expect(await t.ctl.submitPassword('good')).toEqual({ status: 'merged' });
    expect(t.engine.mergeWithPassword).toHaveBeenLastCalledWith(t.vault, 'REMOTE', 'good', expect.anything());
    expect(t.ui()).toMatchObject({ indicator: 'synced', passwordPrompt: false, passwordWrong: false });
    expect(t.onChanged).toHaveBeenCalledTimes(1);
  });

  test('принята ротация с паролем (keyId сменился) → onKeyChanged; без смены ключа — нет', async () => {
    const onKeyChanged = jest.fn();
    const t = setup(onKeyChanged);
    t.results.push({ status: 'needsPassword', remoteJson: 'REMOTE' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.mergeWithPassword.mockImplementationOnce(async () => ({ status: 'merged' }));
    await t.ctl.submitPassword('same-key');
    expect(onKeyChanged).not.toHaveBeenCalled();

    t.results.push({ status: 'needsPassword', remoteJson: 'REMOTE2' });
    await t.ctl.refresh();
    t.engine.mergeWithPassword.mockImplementationOnce(async () => { (t.vault as { keyId: string }).keyId = 'kid-new'; return { status: 'merged' }; });
    await t.ctl.submitPassword('new-password');
    expect(onKeyChanged).toHaveBeenCalledWith(t.vault);
  });

  test('закрытый диалог пароля можно открыть снова с индикатора', async () => {
    const t = setup();
    t.results.push({ status: 'needsPassword', remoteJson: 'R' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.ctl.dismissPasswordPrompt();
    expect(t.ui().passwordPrompt).toBe(false);
    t.ctl.openPasswordPrompt();
    expect(t.ui().passwordPrompt).toBe(true);
  });

  test('чужой файл (differentVault): тот же удалённый файл пароль больше не спрашивает', async () => {
    const t = setup();
    t.results.push({ status: 'needsPassword', remoteJson: 'FOREIGN' }, { status: 'needsPassword', remoteJson: 'FOREIGN' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.engine.mergeWithPassword.mockResolvedValueOnce({ status: 'differentVault' });
    await t.ctl.submitPassword('pwd');
    expect(t.ui()).toMatchObject({ indicator: 'differentVault', passwordPrompt: false });

    await t.ctl.refresh();
    expect(t.ui()).toMatchObject({ indicator: 'differentVault', passwordPrompt: false });
  });

  test('remoteMissing → подтверждение; «загрузить заново» вызывает recreateRemote', async () => {
    const t = setup();
    t.results.push({ status: 'remoteMissing' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui()).toMatchObject({ indicator: 'remoteMissing', missingPrompt: true });
    await t.ctl.recreateRemote();
    expect(t.engine.recreateRemote).toHaveBeenCalledTimes(1);
    expect(t.ui()).toMatchObject({ indicator: 'synced', missingPrompt: false });
  });

  test('remoteChanged на синке → обычный синк заново, без ошибки', async () => {
    const t = setup();
    t.results.push({ status: 'remoteChanged' }, { status: 'uploaded' });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
    expect(t.ui().indicator).toBe('synced');
  });

  describe('overwriteRemote (differentVault → «Заменить файл в Drive моим»)', () => {
    async function differentVault() {
      const t = setup();
      t.results.push({ status: 'differentVault' });
      t.ctl.start(t.vault, t.onChanged);
      await t.flush();
      expect(t.ui().indicator).toBe('differentVault');
      return t;
    }

    test('uploaded → synced; движку передан vault из памяти', async () => {
      const t = await differentVault();
      await t.ctl.overwriteRemote();
      expect(t.engine.overwriteRemote).toHaveBeenCalledWith(t.vault, expect.anything());
      expect(t.ui().indicator).toBe('synced');
    });

    test('remoteChanged → индикатор и обычный синк', async () => {
      const t = await differentVault();
      t.engine.overwriteRemote.mockResolvedValueOnce({ status: 'remoteChanged' });
      t.engine.sync.mockClear();
      await t.ctl.overwriteRemote();
      await t.flush();
      expect(t.engine.sync).toHaveBeenCalledTimes(1);
      expect(t.ui().indicator).toBe('synced');
    });

    test('remoteMissing → диалог «загрузить заново»', async () => {
      const t = await differentVault();
      t.engine.overwriteRemote.mockResolvedValueOnce({ status: 'remoteMissing' });
      await t.ctl.overwriteRemote();
      expect(t.ui()).toMatchObject({ indicator: 'remoteMissing', missingPrompt: true });
    });

    test('без разблокированного хранилища — ничего не делает', async () => {
      const t = setup();
      expect(await t.ctl.overwriteRemote()).toBeNull();
      expect(t.engine.overwriteRemote).not.toHaveBeenCalled();
    });
  });

  test('неожиданная ошибка — индикатор error, без текста исключения', async () => {
    const t = setup();
    t.engine.sync.mockRejectedValueOnce(new Error('secret-detail'));
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.ui().indicator).toBe('error');
    expect(JSON.stringify(t.ui())).not.toContain('secret-detail');
  });
});

describe('блокировка', () => {
  test('stop снимает таймеры и подписку AppState, отменяет прогон, сбрасывает статус', async () => {
    const t = setup();
    let signal: AbortSignal | undefined;
    t.engine.sync.mockImplementation(async (_v, s) => {
      signal = s;
      await new Promise<void>((resolve) => s?.addEventListener('abort', () => resolve()));
      return { status: 'uploaded' };
    });
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.listeners.size).toBe(1);
    await t.ctl.saveLocal(t.vault);   // взведён debounce

    t.ctl.stop();
    await t.flush();

    expect(signal?.aborted).toBe(true);
    expect(t.listeners.size).toBe(0);
    expect(t.ctl.started).toBe(false);
    expect(t.ui()).toMatchObject({ indicator: 'idle', passwordPrompt: false });
    t.engine.sync.mockClear();
    jest.advanceTimersByTime(PERIODIC_SYNC_MS * 2);
    await t.flush();
    expect(t.engine.sync).not.toHaveBeenCalled();
    expect(t.onChanged).not.toHaveBeenCalled();   // результат отменённого прогона не применяется
  });

  test('после stop сохранение пишется локально, но синк не планируется', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    t.ctl.stop();
    t.engine.sync.mockClear();
    await t.ctl.saveLocal(t.vault);
    jest.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2);
    await t.flush();
    expect(t.engine.sync).not.toHaveBeenCalled();
  });

  test('повторный start перезапускает всё чисто (одна подписка)', async () => {
    const t = setup();
    t.ctl.start(t.vault, t.onChanged);
    t.ctl.start(t.vault, t.onChanged);
    await t.flush();
    expect(t.listeners.size).toBe(1);
  });
});
