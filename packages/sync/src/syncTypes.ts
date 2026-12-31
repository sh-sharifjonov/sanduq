// Типы синхронизации — зеркало C# Sanduq.Sync (Abstractions.cs, SyncResult.cs). Без React/Expo.

import type { Vault } from '../../core/src/sanduq';

/** Метаданные файла в Drive. `version` монотонно растёт при любом изменении. */
export interface RemoteFileInfo {
  fileId: string;
  version: number;
  /** Unix ms. */
  modifiedTime: number;
}

/** Удалённое хранилище (Drive: видимый `Sanduq/vault.sanduq`). Ошибки — `RemoteStorageError`. */
export interface RemoteVaultStorage {
  /** null — файла нет. */
  getInfo(signal?: AbortSignal): Promise<RemoteFileInfo | null>;
  download(signal?: AbortSignal): Promise<{ json: string; info: RemoteFileInfo }>;
  /** Создать (`existing` = null) или обновить файл. */
  upload(json: string, existing: RemoteFileInfo | null, signal?: AbortSignal): Promise<RemoteFileInfo>;
  // Лишние файлы vault.sanduq (SYNC.md, «Несколько файлов в Drive»). Реализации с одним файлом
  // (фейки) могут не определять эти методы.
  listDuplicates?(signal?: AbortSignal): Promise<RemoteFileInfo[]>;
  downloadDuplicate?(fileId: string, signal?: AbortSignal): Promise<string>;
  deleteDuplicate?(fileId: string, signal?: AbortSignal): Promise<void>;
  // Ревизии файла в Drive (ADR 0008, решение 6). Фейки без ревизий могут не определять эти методы.
  /** Все ревизии файла, включая текущую (её удалить нельзя). */
  listRevisions?(fileId: string, signal?: AbortSignal): Promise<RemoteRevision[]>;
  /** Содержимое ревизии (шифротекст); null — такой ревизии уже нет. */
  downloadRevision?(fileId: string, revisionId: string, signal?: AbortSignal): Promise<string | null>;
  /** Нет такой ревизии (уже удалена) — не ошибка. */
  deleteRevision?(fileId: string, revisionId: string, signal?: AbortSignal): Promise<void>;
}

/** Ревизия файла в Drive. `modifiedTime` — по часам Drive (Unix ms). */
export interface RemoteRevision {
  id: string;
  modifiedTime: number;
}

/** Прежняя версия файла хранилища для списка «Прошлые версии». */
export interface RemoteVersion extends RemoteRevision {
  fileId: string;
  /** Текущее содержимое файла в Drive (последняя ревизия). */
  current: boolean;
}

/** Ошибки связи и доступа — те же статусы, что у синка. */
export type RemoteAccessStatus = 'offline' | 'authRequired' | 'accessRevoked';

/** `versions` — новые первыми; null — файла в Drive нет. */
export type VersionList = { status: 'ok'; versions: RemoteVersion[] | null } | { status: RemoteAccessStatus };

export type VersionOpen =
  /** `vault` — отдельный объект только для просмотра; закончив, вызвать `lock()`. `otherVault` — версия другого хранилища. */
  | { status: 'opened'; vault: Vault; otherVault: boolean }
  /** Ключа этой версии нет: нужен мастер-пароль, который действовал тогда. */
  | { status: 'needsPassword' | 'wrongPassword' }
  /** Drive уже удалил эту версию. */
  | { status: 'gone' }
  | { status: 'corrupted' | 'updateRequired' }
  | { status: RemoteAccessStatus };

/**
 * Отметка «ревизии старше ротации» (ADR 0008, решение 6); секретов нет. `uploadedAt` — `modifiedTime` Drive у первой
 * загрузки файла на новом vault key (null — ещё не загружен); ревизии старее него зашифрованы прежним ключом.
 * `purge` — удалить их после загрузки (галочка в диалоге ротации); false — оставить, Settings предложит «Удалить сейчас».
 */
export interface RotationMarker {
  uploadedAt: number | null;
  purge: boolean;
}

/** Ревизии до ротации, ещё лежащие в Drive. `until` — Unix ms, к которому Google удалит их сам (~30 дней). */
export interface OldRevisions {
  count: number;
  until: number;
}

/** Локальная копия: `vault.sanduq` + `sync-state.json`. Запись атомарна. */
export interface LocalVaultStorage {
  /** null — локального файла нет. */
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
  /** Нет файла или он испорчен — `EMPTY_SYNC_STATE`. */
  readState(): Promise<SyncState>;
  writeState(state: SyncState): Promise<void>;
  /** Удалить только файл хранилища (состояние синка остаётся). Нужен режиму «база только в Drive» (мобильный). */
  deleteVault?(): Promise<void>;
}

/** Состояние синхронизации (секретов не содержит). `dirty` — правки, не загруженные в Drive. */
export interface SyncState {
  remoteFileId: string | null;
  lastSyncedVersion: number | null;
  /** ISO 8601. */
  lastSyncedAt: string | null;
  dirty: boolean;
  /** Отметка ротации vault key; отсутствует — ротации не было (или всё уже удалено). */
  rotation?: RotationMarker | null;
}

export const EMPTY_SYNC_STATE: SyncState = Object.freeze({
  remoteFileId: null, lastSyncedVersion: null, lastSyncedAt: null, dirty: false,
});

/** Классы ошибок удалённого хранилища (SYNC.md, «Ошибки»). */
export type RemoteErrorKind =
  /** Нет сети, 5xx, 429, таймаут — повторить позже. */
  | 'transient'
  /** 401 и токен не обновился — нужен вход в Google. */
  | 'unauthorized'
  /** 403 — доступ к Drive отозван. */
  | 'forbidden';

export class RemoteStorageError extends Error {
  constructor(readonly kind: RemoteErrorKind, message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'RemoteStorageError';
  }
}

/** Отмена вызывающим (`AbortSignal`) — не маппится ни в какой статус. */
export class SyncAbortError extends Error {
  constructor() { super('Aborted'); this.name = 'AbortError'; }
}

export function isAbortError(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new SyncAbortError();
}

export type SyncStatus =
  /** Удалённо ничего не менялось, локальных правок нет. */
  | 'upToDate'
  /** Локальные правки (или новое хранилище) загружены в Drive. */
  | 'uploaded'
  /** Удалённые изменения слиты с локальными; результат записан локально и лежит в Drive (загружен, если там был не ровно он). */
  | 'merged'
  /** Пароль сменили на другом устройстве (или чужое хранилище): нужен мастер-пароль удалённого файла. */
  | 'needsPassword'
  | 'wrongPassword'
  /** В этом Google-аккаунте другое хранилище (другой vault key). Ничего не изменено. */
  | 'differentVault'
  /** Файл был в Drive, а теперь его нет. Загрузить заново — только с подтверждением. */
  | 'remoteMissing'
  /** `overwriteRemote`: файл в Drive изменился между чтением и записью (или идёт синк). Ничего не записано. */
  | 'remoteChanged'
  /** Нет сети / 5xx / 429: dirty сохранён, повтор через `retryAfterMs`. */
  | 'offline'
  /** 401 и токен не обновился — нужен вход в Google. */
  | 'authRequired'
  /** 403 — доступ к Drive отозван. */
  | 'accessRevoked'
  /** Удалённый файл повреждён. Drive не перезаписан. */
  | 'remoteCorrupted'
  /** Удалённый файл новее поддерживаемой версии формата. Запись в Drive запрещена. */
  | 'updateRequired';

export interface SyncResult {
  status: SyncStatus;
  /** Для `needsPassword`: удалённый файл (шифротекст) для `mergeWithPassword`. */
  remoteJson?: string;
  /** Для `needsPassword`: `vaultId` удалённого файла совпадает с нашим — пароль сменили на другом устройстве, а не чужое хранилище. */
  sameVault?: boolean;
  /** Для `offline`: через сколько мс повторить (экспоненциально, 5 с → 5 мин). */
  retryAfterMs?: number;
  /** Исходная ошибка (сообщения не содержат секретов). */
  error?: unknown;
}

export const isSuccess = (r: SyncResult): boolean =>
  r.status === 'upToDate' || r.status === 'uploaded' || r.status === 'merged';

/** Задержка повтора после временных ошибок: 5 с, 10 с, 20 с … не больше 5 минут. */
export const SyncBackoff = {
  initialMs: 5_000,
  maxMs: 5 * 60_000,
  /** @param consecutiveFailures сколько временных ошибок подряд (≥ 1). */
  delayMs(consecutiveFailures: number): number {
    if (!Number.isInteger(consecutiveFailures) || consecutiveFailures < 1) throw new RangeError('consecutiveFailures must be >= 1');
    const shift = Math.min(consecutiveFailures - 1, 16);
    return Math.min(SyncBackoff.initialMs * 2 ** shift, SyncBackoff.maxMs);
  },
} as const;
