// Клиентская синхронизация локальной копии с Drive — алгоритм строго по docs/SYNC.md.
// Порт C# Sanduq.Sync.SyncEngine 1:1: те же состояния, итоги и правила.
//
// Одновременно идёт один прогон. syncAsync во время прогона ставит «ещё один прогон после текущего»
// (несколько таких вызовов схлопываются в один) и получает его результат.
// Vault не потокобезопасен; JS однопоточный, но await между save() и записью — точки гонки, поэтому
// локальные записи идут под тем же замком (`io`), что и в C#.
import {
  FORMAT_VERSION, Vault, VaultFormatError, WrongPasswordError,
  type Sodium,
} from '../../core/src/sanduq';
import {
  EMPTY_SYNC_STATE, RemoteStorageError, SyncAbortError, SyncBackoff, isAbortError, throwIfAborted,
  type LocalVaultStorage, type OldRevisions, type RemoteErrorKind, type RemoteFileInfo, type RemoteVaultStorage,
  type SyncResult, type SyncState, type SyncStatus,
} from './syncTypes';

export interface SyncEngineDeps {
  remote: RemoteVaultStorage;
  local: LocalVaultStorage;
  sodium: () => Promise<Sodium>;
  /** Unix ms; подменяется в тестах. */
  now?: () => number;
}

/** Открывает файл паролем (KDF) вне вызывающего потока; ошибки — WrongPasswordError / VaultFormatError, как у Vault.open. */
export type VaultOpener = (json: string, password: string) => Promise<Vault>;

class OpenerFailure { constructor(readonly cause: unknown) {} }

/** Drive хранит ревизии не дольше ~30 дней (ADR 0008, решение 6). */
const REVISION_KEEP_MS = 30 * 24 * 3600 * 1000;

class Mutex {
  private tail: Promise<void> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

interface Deferred<T> { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

interface Queued { d: Deferred<SyncResult>; vault: Vault; signal?: AbortSignal }

export class SyncEngine {
  private readonly remote: RemoteVaultStorage;
  private readonly local: LocalVaultStorage;
  private readonly getSodium: () => Promise<Sodium>;
  private readonly now: () => number;

  private readonly io = new Mutex();      // локальный файл + sync-state.json
  private state: SyncState | null = null; // кэш sync-state.json (под io)
  private localEdits = 0;                 // счётчик saveLocal (под io)
  /** Номер saveLocal с ротированным файлом: загрузка более раннего снимка (старый ключ) не считается «первой на новом». */
  private rotationEdits: number | null = null;
  /** Объекты Vault до ротации (прежний ключ): их снимок не должен ни уйти в Drive, ни затереть ротированный файл. */
  private readonly retired = new WeakSet<Vault>();

  private running = false;                // мьютекс прогонов
  private queued: Queued | null = null;
  private transientFailures = 0;

  constructor(deps: SyncEngineDeps) {
    this.remote = deps.remote;
    this.local = deps.local;
    this.getSodium = deps.sodium;
    this.now = deps.now ?? Date.now;
  }

  /** Текущее состояние синхронизации (для индикатора в UI). */
  getState(): Promise<SyncState> {
    return this.io.run(() => this.loadState());
  }

  /**
   * Записать текущее состояние vault локально и пометить dirty. Вызывать после каждой правки
   * (затем — синк с debounce 2 с). Не ходит в сеть.
   */
  saveLocal(vault: Vault): Promise<void> {
    return this.io.run(async () => {
      this.assertLive(vault);
      // save — под замком: иначе более старый снимок мог бы перезаписать результат слияния.
      await this.local.write(vault.save());
      this.localEdits++;
      await this.storeState({ ...(await this.loadState()), dirty: true });
    });
  }

  /**
   * Ротация vault key (ADR 0008): записать ротированное хранилище локально, пометить dirty и поставить отметку
   * «ревизии старше ротации». `purge` — удалить прежние ревизии Drive после загрузки (галочка диалога).
   * Затем — обычный синк. Всё под замком: ни одна загрузка более раннего снимка не станет «первой на новом ключе».
   */
  saveRotated(vault: Vault, purge: boolean, replaced?: Vault): Promise<void> {
    return this.io.run(async () => {
      if (replaced) this.retired.add(replaced);
      await this.local.write(vault.save());
      this.localEdits++;
      this.rotationEdits = this.localEdits;
      await this.storeState({ ...(await this.loadState()), dirty: true, rotation: { uploadedAt: null, purge } });
    });
  }

  /** Ревизии Drive старше ротации (null — отметки нет, файл ещё не загружен на новом ключе или таких ревизий нет). Ошибки Drive — исключением. */
  async oldRevisions(signal?: AbortSignal): Promise<OldRevisions | null> {
    const { state, old } = await this.findOldRevisions(signal);
    return old.length === 0 || state.rotation?.uploadedAt == null
      ? null : { count: old.length, until: state.rotation.uploadedAt + REVISION_KEEP_MS };
  }

  /** «Удалить сейчас»: удалить ревизии старше ротации. Ошибки Drive — исключением (UI покажет и предложит повторить). */
  async deleteOldRevisions(signal?: AbortSignal): Promise<void> {
    await this.io.run(async () => {
      const state = await this.loadState();
      if (state.rotation) await this.storeState({ ...state, rotation: { ...state.rotation, purge: true } });
    });
    await this.purgeOldRevisions(signal);
  }

  /** Синхронизировать (SYNC.md, «Алгоритм»). Ошибки сети и формата — статусом, не исключением. */
  sync(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    if (this.running) {
      const d = this.queued?.d ?? deferred<SyncResult>();
      this.queued = { d, vault, signal };   // последний запрос задаёт vault и сигнал
      return d.promise;
    }
    this.running = true;
    const first = deferred<SyncResult>();
    void this.runLoop({ d: first, vault, signal });
    return first.promise;
  }

  /**
   * Ответ на `needsPassword`: слить удалённый файл с паролем (его заголовок становится текущим),
   * сохранить локально и повторить синк. Неверный пароль, чужое хранилище, повреждённый файл —
   * статусом, ничего не изменив.
   */
  async mergeWithPassword(vault: Vault, remoteJson: string, masterPassword: string, signal?: AbortSignal, open?: VaultOpener): Promise<SyncResult> {
    try {
      // An opener's own failure (not a password/format error) is not "different vault": it propagates.
      let remote: Vault;
      try {
        remote = open ? await open(remoteJson, masterPassword) : Vault.open(await this.getSodium(), remoteJson, masterPassword, this.now);
      } catch (e) {
        if (open && !(e instanceof WrongPasswordError || e instanceof VaultFormatError)) throw new OpenerFailure(e);
        throw e;
      }
      vault.mergeFromOpened(remote);
    } catch (e) {
      if (e instanceof OpenerFailure) throw e.cause;
      if (e instanceof WrongPasswordError) return { status: 'wrongPassword', error: e };
      if (e instanceof VaultFormatError) return fromBadRemote(remoteJson, e);
      // mergeFrom бросает обычную Error ровно в одном случае: пароль подошёл, а vault key другой.
      if (e instanceof Error) return { status: 'differentVault', error: e };
      throw e;
    }
    await this.saveLocal(vault);
    return this.sync(vault, signal);
  }

  /**
   * После `remoteMissing` и подтверждения пользователя: забыть прежний файл в Drive и загрузить
   * локальную копию как новую.
   */
  async recreateRemote(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    await this.io.run(async () => {
      const state = await this.loadState();
      await this.storeState({ ...state, remoteFileId: null, lastSyncedVersion: null });
    });
    return this.sync(vault, signal);
  }

  /**
   * После `differentVault` и подтверждения пользователя: записать локальную копию поверх файла в Drive
   * без слияния. Файла нет — `remoteMissing`; файл изменился между чтением и записью или идёт синк —
   * `remoteChanged` (ничего не записано). Прежняя версия остаётся в ревизиях Drive (SYNC.md).
   */
  async overwriteRemote(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    if (this.running) return { status: 'remoteChanged' };
    this.running = true;
    try {
      throwIfAborted(signal);
      const seen = await this.remote.getInfo(signal);
      if (seen === null) return { status: 'remoteMissing' };
      const { json, edits } = await this.snapshot(vault);
      const now = await this.remote.getInfo(signal);
      if (now === null || now.fileId !== seen.fileId || now.version !== seen.version) return { status: 'remoteChanged' };
      const info = await this.remote.upload(json, now, signal);
      await this.commit(info, edits);
      return { status: 'uploaded' };
    } catch (e) {
      const kind = remoteErrorKind(e, signal);
      if (kind === null) throw e;
      return fromRemoteError(kind, e);
    } finally { this.running = false; }
  }

  /**
   * Первый запуск «локально нет, в Drive есть»: скачать, открыть паролем, сохранить локально.
   * null — в Drive файла нет. Бросает WrongPasswordError / VaultFormatError / RemoteStorageError.
   */
  async openRemote(masterPassword: string, signal?: AbortSignal, open?: VaultOpener, persistLocal = true): Promise<Vault | null> {
    if ((await this.remote.getInfo(signal)) === null) return null;
    const { json, info } = await this.remote.download(signal);
    const vault = open ? await open(json, masterPassword) : Vault.open(await this.getSodium(), json, masterPassword, this.now);
    try {
      await this.io.run(async () => {
        if (persistLocal) await this.local.write(json);   // false — режим «только Drive»: файл остаётся в памяти
        await this.storeState({
          remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: this.iso(), dirty: false,
          ...(await this.sameFileRotation(info.fileId)),
        });
      });
      return vault;
    } catch (e) { vault.lock(); throw e; }
  }

  /**
   * Режим «только Drive»: скачать файл, не сохраняя его локально, и запомнить версию (иначе первый синк
   * заново скачал бы и загрузил слияние). null — в Drive файла нет. Бросает RemoteStorageError / сетевые ошибки.
   */
  async downloadRemote(signal?: AbortSignal): Promise<string | null> {
    if ((await this.remote.getInfo(signal)) === null) return null;
    const { json, info } = await this.remote.download(signal);
    await this.io.run(async () => this.storeState({
      remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: this.iso(), dirty: false,
      ...(await this.sameFileRotation(info.fileId)),
    }));
    return json;
  }

  /**
   * Режим «только Drive»: удалить локальный файл, если всё загружено (под тем же замком, что и saveLocal —
   * правка, сделанная во время загрузки, не потеряется). true — локальной копии больше нет.
   */
  discardLocalIfClean(): Promise<boolean> {
    return this.io.run(async () => {
      const state = await this.loadState();
      if (state.dirty || state.remoteFileId === null || !this.local.deleteVault) return false;
      await this.local.deleteVault();
      return true;
    });
  }

  // ---- прогоны ----

  private async runLoop(first: Queued): Promise<void> {
    let job = first;
    for (;;) {
      try { job.d.resolve(await this.runGuarded(job.vault, job.signal)); }
      catch (e) { job.d.reject(e); }
      if (this.queued === null) { this.running = false; return; }
      job = this.queued;
      this.queued = null;
    }
  }

  private async runGuarded(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    let result: SyncResult;
    try {
      throwIfAborted(signal);
      result = await this.runOnce(vault, signal);
    } catch (e) {
      const kind = remoteErrorKind(e, signal);
      if (kind === null) throw e;
      result = fromRemoteError(kind, e);
    }
    if (result.status === 'offline') {
      this.transientFailures++;
      return { ...result, retryAfterMs: SyncBackoff.delayMs(this.transientFailures) };
    }
    this.transientFailures = 0;
    return result;
  }

  private async runOnce(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    const absorbed = await this.absorbDuplicates(vault, signal);
    const result = await this.syncMainFile(vault, signal);
    if (result.status === 'uploaded' || result.status === 'merged' || result.status === 'upToDate') {
      // Не вышло — не страшно: отметка остаётся, повтор при следующем синке (ADR 0008, решение 6).
      try { if ((await this.getState()).rotation?.purge) await this.purgeOldRevisions(signal); }
      catch (e) { if (remoteErrorKind(e, signal) === null) throw e; }
    }
    // Удалять лишние файлы можно только когда их содержимое точно лежит в основном файле.
    if (absorbed.length > 0 && (result.status === 'uploaded' || result.status === 'merged')) {
      for (const fileId of absorbed) {
        try { await this.remote.deleteDuplicate?.(fileId, signal); }
        catch (e) {
          // Не удалось — не страшно: файл останется лишним, следующий синк сольёт его повторно.
          if (remoteErrorKind(e, signal) === null) throw e;
        }
      }
    }
    return result;
  }

  /**
   * Несколько файлов `vault.sanduq` (гонка при создании, повтор создания после таймаута): слить лишние
   * в vault без пароля и сохранить локально (dirty). Файлы, которые без пароля не сливаются (другое
   * хранилище / пароль сменён) или не читаются, остаются в Drive нетронутыми.
   */
  private async absorbDuplicates(vault: Vault, signal?: AbortSignal): Promise<string[]> {
    const duplicates = (await this.remote.listDuplicates?.(signal)) ?? [];
    const absorbed: string[] = [];
    for (const duplicate of duplicates) {
      const json = await this.remote.downloadDuplicate!(duplicate.fileId, signal);
      try {
        if (vault.tryMergeFrom(json) === 'merged') absorbed.push(duplicate.fileId);
      } catch (e) {
        if (!(e instanceof VaultFormatError)) throw e;
      }
    }
    if (absorbed.length > 0) await this.saveLocal(vault);
    return absorbed;
  }

  private async syncMainFile(vault: Vault, signal?: AbortSignal): Promise<SyncResult> {
    let info = await this.remote.getInfo(signal);
    const state = await this.getState();   // после сетевого запроса — самое свежее dirty

    if (info === null) {                                              // в Drive файла нет
      if (state.remoteFileId !== null) return { status: 'remoteMissing' };
      const { json, edits } = await this.snapshot(vault);
      info = await this.remote.upload(json, null, signal);
      await this.commit(info, edits);
      return { status: 'uploaded' };
    }

    if (info.fileId === state.remoteFileId && info.version === state.lastSyncedVersion) {   // удалённо без изменений
      if (!state.dirty) {
        await this.commit(info, null);                                // только lastSyncedAt
        return { status: 'upToDate' };
      }
      const { json, edits } = await this.snapshot(vault);
      info = await this.remote.upload(json, info, signal);
      await this.commit(info, edits);
      return { status: 'uploaded' };
    }

    // удалённо есть изменения
    const { json: remoteJson, info: downloaded } = await this.remote.download(signal);
    let outcome;
    try { outcome = vault.tryMergeFrom(remoteJson); }
    catch (e) {
      if (e instanceof VaultFormatError) return fromBadRemote(remoteJson, e);   // Drive не перезаписываем
      throw e;
    }
    if (outcome === 'passwordChangedElsewhere') return { status: 'needsPassword', remoteJson, sameVault: remoteVaultId(remoteJson) === vault.vaultId };

    // результат слияния — сразу локально, затем в Drive, если там лежит не ровно он
    const { merged, mergedEdits, inDrive } = await this.io.run(async () => {
      this.assertLive(vault);
      const edits = this.localEdits;
      const json = vault.save();
      // Не по dirty: его нет и у правки, которую в Drive затёрла чужая загрузка. Ротацию загружаем всегда:
      // `uploadedAt` (и удаление ревизий под прежним паролем) — только по ответу на свою загрузку.
      const same = (await this.loadState()).rotation?.uploadedAt !== null && vault.sameContent(json, remoteJson);
      await this.local.write(json);
      return { merged: json, mergedEdits: edits, inDrive: same };
    });

    info = inDrive ? downloaded : await this.remote.upload(merged, downloaded, signal);
    await this.commit(info, mergedEdits);
    return { status: 'merged' };
  }

  /** Снимок для загрузки и номер последнего локального сохранения, которое в него вошло. */
  private snapshot(vault: Vault): Promise<{ json: string; edits: number }> {
    // счётчик под тем же замком, что и saveLocal
    return this.io.run(async () => { this.assertLive(vault); return { json: vault.save(), edits: this.localEdits }; });
  }

  /** Синк мог начаться со старым объектом Vault до ротации: он завершается как «повторить позже» (при успехе — это был бы откат ротации). */
  private assertLive(vault: Vault): void {
    if (this.retired.has(vault)) throw new SyncAbortError();
  }

  /**
   * Зафиксировать загрузку/проверку: снимок `edits` лежит в Drive. dirty снимается, только если после снимка не было saveLocal
   * (`edits` = null — загрузки не было, dirty не трогаем).
   */
  private commit(info: RemoteFileInfo, edits: number | null): Promise<void> {
    return this.io.run(async () => {
      const state = await this.loadState();
      const dirty = edits === null ? state.dirty : this.localEdits !== edits;
      const first = edits !== null && state.rotation?.uploadedAt === null && (this.rotationEdits === null || edits >= this.rotationEdits);
      await this.storeState({
        remoteFileId: info.fileId, lastSyncedVersion: info.version, lastSyncedAt: this.iso(), dirty,
        ...(state.rotation ? { rotation: first ? { ...state.rotation, uploadedAt: info.modifiedTime } : state.rotation } : {}),
      });
    });
  }

  /** Повторное открытие того же файла (режим «только Drive») не должно терять отметку ротации. Под io. */
  private async sameFileRotation(fileId: string): Promise<Pick<SyncState, 'rotation'>> {
    const { remoteFileId, rotation } = await this.loadState();
    return remoteFileId === fileId && rotation ? { rotation } : {};
  }

  private async findOldRevisions(signal?: AbortSignal): Promise<{ state: SyncState; old: Array<{ id: string }> }> {
    const state = await this.getState();
    const at = state.rotation?.uploadedAt;
    if (at == null || state.remoteFileId === null || !this.remote.listRevisions) return { state, old: [] };
    const all = await this.remote.listRevisions(state.remoteFileId, signal);
    return { state, old: all.filter((r) => r.modifiedTime < at) };   // текущая ревизия не старее загрузки: её не трогаем
  }

  private async purgeOldRevisions(signal?: AbortSignal): Promise<void> {
    const { state, old } = await this.findOldRevisions(signal);
    if (!state.rotation || state.rotation.uploadedAt === null || !this.remote.deleteRevision) return;
    for (const r of old) await this.remote.deleteRevision(state.remoteFileId!, r.id, signal);
    // Все удалены: отметка не нужна. Новые ротации ставят свою; commit мог обновить состояние за время запросов.
    await this.io.run(async () => {
      const now = await this.loadState();
      if (now.rotation?.uploadedAt === state.rotation!.uploadedAt) await this.storeState({ ...now, rotation: null });
    });
  }

  private async loadState(): Promise<SyncState> {
    return (this.state ??= await this.local.readState());
  }

  private async storeState(state: SyncState): Promise<void> {
    await this.local.writeState(state);   // каждое изменение — сразу в sync-state.json
    this.state = state;
  }

  private iso(): string { return new Date(this.now()).toISOString(); }
}

/** null — не ошибка удалённого хранилища (отмена, баг): пробросить как есть. */
function remoteErrorKind(e: unknown, signal?: AbortSignal): RemoteErrorKind | null {
  if (e instanceof RemoteStorageError) return e.kind;
  if (isAbortError(e)) return signal?.aborted ? null : 'transient';   // без отмены вызывающим — таймаут запроса
  if (e instanceof TypeError) return 'transient';                      // fetch: «Network request failed»
  if (e instanceof Error && e.name === 'TimeoutError') return 'transient';
  return null;
}

function fromRemoteError(kind: RemoteErrorKind, error: unknown): SyncResult {
  const status: SyncStatus = kind === 'unauthorized' ? 'authRequired' : kind === 'forbidden' ? 'accessRevoked' : 'offline';
  return { status, error };
}

/**
 * Файл не читается: записан более новой версией формата («обновите приложение») или повреждён
 * (восстановить из ревизии Drive). В обоих случаях запись в Drive запрещена.
 */
function fromBadRemote(remoteJson: string, error: VaultFormatError): SyncResult {
  return { status: isNewerFormat(remoteJson) ? 'updateRequired' : 'remoteCorrupted', error };
}

/** `vaultId` удалённого файла; v1 и нечитаемое — null (чужое хранилище или без идентификатора). */
function remoteVaultId(json: string): string | null {
  try {
    const root: unknown = JSON.parse(json);
    const id = typeof root === 'object' && root !== null ? (root as Record<string, unknown>).vaultId : undefined;
    return typeof id === 'string' ? id : null;
  } catch { return null; }
}

function isNewerFormat(json: string): boolean {
  try {
    const root: unknown = JSON.parse(json);
    if (typeof root !== 'object' || root === null) return false;
    const r = root as Record<string, unknown>;
    return r.format === 'sanduq' && typeof r.version === 'number' && Number.isInteger(r.version)
      && r.version > FORMAT_VERSION;
  } catch { return false; }
}

export { EMPTY_SYNC_STATE };
