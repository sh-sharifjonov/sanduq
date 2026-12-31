// Оркестрация синка в приложении (аналог Desktop SyncService): триггеры, повтор при Offline, статус для UI.
// Триггеры (SYNC.md): после разблокировки; через 2 с после последнего сохранения; при возврате в
// foreground (не чаще раза в 30 с); каждые 5 мин, пока хранилище разблокировано; вручную (pull-to-refresh).
// Блокировка (`stop`) снимает таймеры и отменяет текущий прогон.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { Vault } from '../../../../packages/core/src/sanduq';
import type { SignInOutcome } from './GoogleAuth';
import type { SyncEngine } from '../../../../packages/sync/src/SyncEngine';
import { isAbortError, type OldRevisions, type RemoteStorageError, type RemoteVaultStorage, type RemoteVersion, type SyncResult, type VersionList, type VersionOpen } from '../../../../packages/sync/src/syncTypes';

export const SAVE_DEBOUNCE_MS = 2_000;
export const PERIODIC_SYNC_MS = 5 * 60_000;
export const FOREGROUND_MIN_INTERVAL_MS = 30_000;

export type SyncIndicator =
  | 'idle'            // ещё не синхронизировали в этой сессии
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'notConfigured'   // нет идентификаторов OAuth-клиента (GOOGLE_SETUP.md)
  | 'signedOut'       // не выполнен вход в Google
  | 'authRequired'    // 401, токен не обновился
  | 'accessRevoked'   // 403
  | 'needsPassword'
  | 'differentVault'
  | 'remoteChanged'     // файл в Drive изменился во время «заменить моим»; сразу идёт обычный синк
  | 'remoteMissing'
  | 'remoteCorrupted'
  | 'updateRequired'
  | 'error';

export interface SyncUiState {
  indicator: SyncIndicator;
  /** Unix ms последней успешной проверки/синка. */
  lastSyncedAt: number | null;
  /** Диалог «нужен мастер-пароль удалённого файла». */
  passwordPrompt: boolean;
  passwordWrong: boolean;
  passwordBusy: boolean;
  /** Диалог «файл пропал из Drive — загрузить заново?». */
  missingPrompt: boolean;
  /** Есть ли прогон, ждущий повтора (для отладки/тестов). */
  retryInMs: number | null;
  /** Режим «только Drive»: на устройстве лежат правки, ещё не отправленные в Drive. */
  pending: boolean;
}

const INITIAL_UI: SyncUiState = {
  indicator: 'idle', lastSyncedAt: null, passwordPrompt: false, passwordWrong: false, passwordBusy: false,
  missingPrompt: false, retryInMs: null, pending: false,
};

export interface AppStateLike {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export interface SyncControllerDeps {
  engine: Pick<SyncEngine, 'sync' | 'saveLocal' | 'saveRotated' | 'oldRevisions' | 'deleteOldRevisions' | 'discardLocalIfClean' | 'mergeWithPassword' | 'recreateRemote' | 'overwriteRemote' | 'getState'
    | 'repairRemote' | 'listVersions' | 'openVersion'>;
  remote: Pick<RemoteVaultStorage, 'getInfo'>;
  account: {
    isConfigured(): boolean;
    isSignedIn(): boolean;
    restore(): Promise<boolean>;
    signIn(): Promise<SignInOutcome>;
    signOut(): Promise<void>;
  };
  appState: AppStateLike;
  /** Настройка «Хранить копию на устройстве»; без неё — true (копия хранится всегда). */
  keepCopy?: () => boolean;
  /** Unix ms. */
  now?: () => number;
  /** Принята ротация с другого устройства (пароль введён): vault key сменился — заменить копии на устройстве (биометрия). */
  onKeyChanged?: (vault: Vault) => void;
}

export type ProbeResult =
  | { ok: true; hasRemote: boolean }
  | { ok: false; reason: 'notConfigured' | 'cancelled' | 'noDriveAccess' | 'failed' | 'network' };

export class SyncController {
  readonly useStatus: UseBoundStore<StoreApi<SyncUiState>> = create<SyncUiState>(() => ({ ...INITIAL_UI }));

  private readonly now: () => number;
  private vault: Vault | null = null;
  private onChanged: (() => void) | null = null;
  private generation = 0;
  private abort: AbortController | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private appSub: { remove(): void } | null = null;
  private lastRunAt = 0;
  private pendingRemoteJson: string | null = null;
  /** Чужой файл (тот же шифротекст) больше не спрашиваем (SYNC.md, Desktop). */
  private ignoredRemoteJson: string | null = null;

  constructor(private readonly deps: SyncControllerDeps) {
    this.now = deps.now ?? Date.now;
  }

  get started(): boolean { return this.vault !== null; }

  // ---- жизненный цикл ----

  /** После разблокировки: запустить таймеры и первый синк. `onChanged` — слияние изменило vault. */
  start(vault: Vault, onChanged: () => void): void {
    this.stop();
    const gen = ++this.generation;
    this.vault = vault;
    this.onChanged = onChanged;
    this.abort = new AbortController();
    this.appSub = this.deps.appState.addEventListener('change', (s) => {
      if (s === 'active' && this.now() - this.lastRunAt >= FOREGROUND_MIN_INTERVAL_MS) void this.run();
    });
    this.periodicTimer = setInterval(() => void this.run(), PERIODIC_SYNC_MS);
    void (async () => {
      try {
        const st = await this.deps.engine.getState();
        if (gen === this.generation && st.lastSyncedAt) this.setUi({ lastSyncedAt: Date.parse(st.lastSyncedAt) || null });
        if (gen === this.generation && !this.keepCopy()) this.setUi({ pending: st.dirty });
      } catch { /* состояние не прочитано — индикатор без времени */ }
      if (gen === this.generation) await this.run();
    })();
  }

  /** Блокировка: остановить таймеры, отменить прогон, забыть vault и удалённый шифротекст. */
  stop(): void {
    this.generation++;
    this.abort?.abort();
    this.abort = null;
    for (const t of [this.debounceTimer, this.retryTimer]) if (t) clearTimeout(t);
    this.debounceTimer = this.retryTimer = null;
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    this.periodicTimer = null;
    this.appSub?.remove();
    this.appSub = null;
    this.vault = null;
    this.onChanged = null;
    this.pendingRemoteJson = null;
    this.ignoredRemoteJson = null;
    this.lastRunAt = 0;
    this.useStatus.setState({ ...INITIAL_UI });
  }

  // ---- триггеры ----

  /** Любая правка: локально (dirty) всегда, даже без входа в Google; синк — через 2 с после последней. */
  async saveLocal(vault: Vault): Promise<void> {
    await this.deps.engine.saveLocal(vault);
    this.scheduleSync();
  }

  /** Ротация vault key: запись + отметка ротации (`purge` — удалить прежние ревизии Drive после загрузки), затем синк. */
  async saveRotated(vault: Vault, purge: boolean): Promise<void> {
    await this.deps.engine.saveRotated(vault, purge);
    this.scheduleSync();
  }

  /** Ревизии Drive старше ротации (Настройки); null — нет. Бросает, если Drive недоступен. */
  oldRevisions(): Promise<OldRevisions | null> { return this.deps.engine.oldRevisions(); }

  /** «Удалить сейчас». Бросает, если Drive недоступен. */
  deleteOldRevisions(): Promise<void> { return this.deps.engine.deleteOldRevisions(); }

  /** «Прошлые версии» (ревизии Drive), новые первыми. */
  listVersions(): Promise<VersionList> { return this.deps.engine.listVersions(); }

  /** Открыть версию только для просмотра; до разблокировки (файл в Drive повреждён) — только с паролем. Вызывающий сам делает `lock()`. */
  openVersion(version: RemoteVersion, password?: string): Promise<VersionOpen> {
    return this.deps.engine.openVersion(this.vault, version, password);
  }

  private scheduleSync(): void {
    if (!this.started) return;
    if (!this.keepCopy()) this.setUi({ pending: true });
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => { this.debounceTimer = null; void this.run(); }, SAVE_DEBOUNCE_MS);
  }

  /** Переключатель «Хранить копию на устройстве» (настройка уже изменена): включили — пишем файл, выключили — удаляем, когда всё отправлено. */
  async applyKeepCopy(vault: Vault | null): Promise<void> {
    if (vault && !vault.isLocked && this.keepCopy()) await this.deps.engine.saveLocal(vault);
    else await this.discardIfClean();
    if (this.started) void this.run();
  }

  /** Кнопка / pull-to-refresh. */
  refresh(): Promise<SyncResult | null> { return this.run(); }

  // ---- действия пользователя ----

  async signIn(): Promise<SignInOutcome> {
    const r = await this.deps.account.signIn();
    if (r.ok) void this.run();
    return r;
  }

  async signOut(): Promise<void> {
    this.abort?.abort();
    if (this.started) this.abort = new AbortController();
    await this.deps.account.signOut();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.started) this.setUi({ indicator: 'signedOut', retryInMs: null });
  }

  /** Welcome: вход в Google и проверка, есть ли в Drive хранилище. */
  async signInAndProbe(): Promise<ProbeResult> {
    const r = await this.deps.account.signIn();
    if (!r.ok) return r;
    try {
      return { ok: true, hasRemote: (await this.deps.remote.getInfo()) !== null };
    } catch (e) {
      return { ok: false, reason: isRemoteError(e) && e.kind !== 'transient' ? 'noDriveAccess' : 'network' };
    }
  }

  /** Пароль к удалённому файлу (`needsPassword`). Неверный — диалог остаётся. */
  async submitPassword(password: string): Promise<SyncResult | null> {
    const vault = this.vault;
    const remoteJson = this.pendingRemoteJson;
    if (!vault || remoteJson === null) return null;
    const gen = this.generation;
    const keyBefore = vault.keyId;
    this.setUi({ passwordBusy: true, passwordWrong: false });
    let result: SyncResult;
    try {
      result = await this.deps.engine.mergeWithPassword(vault, remoteJson, password, this.abort?.signal);
    } catch (e) {
      if (gen === this.generation) this.setUi({ passwordBusy: false, ...(isAbortError(e) ? {} : { indicator: 'error' as const }) });
      return null;
    }
    if (gen !== this.generation) return null;
    this.setUi({ passwordBusy: false });
    if (result.status === 'wrongPassword') { this.setUi({ passwordWrong: true }); return result; }
    if (result.status === 'differentVault') this.ignoredRemoteJson = remoteJson;
    this.pendingRemoteJson = null;
    this.setUi({ passwordPrompt: false, passwordWrong: false });
    if (!vault.isLocked && vault.keyId !== keyBefore) this.deps.onKeyChanged?.(vault);
    this.apply(result);
    return result;
  }

  openPasswordPrompt(): void {
    if (this.pendingRemoteJson !== null) this.setUi({ passwordPrompt: true, passwordWrong: false });
  }
  dismissPasswordPrompt(): void { this.setUi({ passwordPrompt: false, passwordWrong: false }); }

  openMissingPrompt(): void { this.setUi({ missingPrompt: true }); }
  dismissMissingPrompt(): void { this.setUi({ missingPrompt: false }); }

  /** Подтверждено «загрузить заново» после `remoteMissing`. */
  async recreateRemote(): Promise<SyncResult | null> {
    const vault = this.vault;
    if (!vault) return null;
    const gen = this.generation;
    this.setUi({ missingPrompt: false, indicator: 'syncing' });
    return this.finish(gen, () => this.deps.engine.recreateRemote(vault, this.abort?.signal));
  }

  /** `differentVault` подтверждено: заменить файл в Drive копией из памяти (работает и в режиме «только Drive»). */
  async overwriteRemote(): Promise<SyncResult | null> {
    const vault = this.vault;
    if (!vault) return null;
    const gen = this.generation;
    this.setUi({ indicator: 'syncing' });
    return this.finish(gen, () => this.deps.engine.overwriteRemote(vault, this.abort?.signal));
  }

  /** `remoteCorrupted` подтверждено: слить последнюю читаемую версию и заменить повреждённый файл в Drive. */
  async repairRemote(): Promise<SyncResult | null> {
    const vault = this.vault;
    if (!vault) return null;
    const gen = this.generation;
    this.setUi({ indicator: 'syncing' });
    return this.finish(gen, () => this.deps.engine.repairRemote(vault, this.abort?.signal));
  }

  // ---- прогон ----

  private keepCopy(): boolean { return this.deps.keepCopy?.() ?? true; }

  /** Режим «только Drive»: всё отправлено — локальный файл удаляем; иначе показываем «не отправлено». */
  private async discardIfClean(): Promise<void> {
    if (this.keepCopy()) { this.setUi({ pending: false }); return; }
    const gen = this.generation;
    try {
      const gone = await this.deps.engine.discardLocalIfClean();
      if (gen === this.generation) this.setUi({ pending: !gone });
    } catch { /* файл остаётся — это безопасно, повторим после следующего синка */ }
  }

  private async run(): Promise<SyncResult | null> {
    const vault = this.vault;
    if (!vault || vault.isLocked) return null;
    const { account, engine } = this.deps;
    if (!account.isConfigured()) { this.setUi({ indicator: 'notConfigured' }); return null; }
    const gen = this.generation;
    // Не только при старте: разблокировали без сети — вход восстановится при следующем прогоне, а не после блокировки.
    if (!account.isSignedIn()) {
      const ok = await account.restore();
      if (gen !== this.generation) return null;
      if (!ok) { this.setUi({ indicator: 'signedOut' }); return null; }
    }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.setUi({ indicator: 'syncing', retryInMs: null });
    return this.finish(gen, () => engine.sync(vault, this.abort?.signal));
  }

  private async finish(gen: number, work: () => Promise<SyncResult>): Promise<SyncResult | null> {
    this.lastRunAt = this.now();
    let result: SyncResult;
    try {
      result = await work();
    } catch (e) {
      // Отмена (блокировка) — не ошибка; прочее — без текста исключения: в нём могут быть данные.
      if (gen === this.generation && !isAbortError(e)) this.setUi({ indicator: 'error' });
      return null;
    }
    if (gen !== this.generation) return null;
    this.apply(result);
    return result;
  }

  private apply(result: SyncResult): void {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }   // любой иной итог снимает повтор
    this.setUi({ retryInMs: null });
    switch (result.status) {
      case 'upToDate':
      case 'uploaded':
      case 'merged':
        this.setUi({ indicator: 'synced', lastSyncedAt: this.now() });
        void this.discardIfClean();
        if (result.status === 'merged') this.onChanged?.();
        break;
      case 'offline': {
        const delay = result.retryAfterMs ?? 5_000;
        this.setUi({ indicator: 'offline', retryInMs: delay });
        const gen = this.generation;
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (gen === this.generation) void this.run();
        }, delay);
        break;
      }
      case 'needsPassword':
        if (result.remoteJson !== undefined && result.remoteJson === this.ignoredRemoteJson) {
          this.setUi({ indicator: 'differentVault' });
        } else {
          this.pendingRemoteJson = result.remoteJson ?? null;
          this.setUi({ indicator: 'needsPassword', passwordPrompt: true, passwordWrong: false });
        }
        break;
      case 'differentVault': this.setUi({ indicator: 'differentVault' }); break;
      case 'remoteChanged': this.setUi({ indicator: 'remoteChanged' }); void this.run(); break;
      case 'remoteMissing': this.setUi({ indicator: 'remoteMissing', missingPrompt: true }); break;
      case 'authRequired': this.setUi({ indicator: 'authRequired' }); break;
      case 'accessRevoked': this.setUi({ indicator: 'accessRevoked' }); break;
      case 'remoteCorrupted': this.setUi({ indicator: 'remoteCorrupted' }); break;
      case 'updateRequired': this.setUi({ indicator: 'updateRequired' }); break;
      case 'wrongPassword': this.setUi({ indicator: 'needsPassword' }); break;
    }
  }

  private setUi(patch: Partial<SyncUiState>): void { this.useStatus.setState(patch); }
}

function isRemoteError(e: unknown): e is RemoteStorageError {
  return e instanceof Error && e.name === 'RemoteStorageError';
}
