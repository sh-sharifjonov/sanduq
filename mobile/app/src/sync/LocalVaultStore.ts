// Локальная копия файла хранилища. Запись атомарна: tmp → move.
// Зеркало C# FileLocalVaultStore (Sanduq.Sync).
import * as FileSystem from 'expo-file-system/legacy';
import { EMPTY_SYNC_STATE, type LocalVaultStorage, type SyncState } from '../../../../packages/sync/src/syncTypes';

import { VAULT_FILE_NAME, SYNC_STATE_FILE_NAME } from './fileNames';
import { vaultLocation, type ExternalVaultFolder, type VaultLocation } from './vaultLocation';
export { VAULT_FILE_NAME, SYNC_STATE_FILE_NAME };

/** Минимум файловой системы, нужный хранилищу (подменяется в тестах). */
export interface VaultFs {
  readonly documentDirectory: string;
  exists(uri: string): Promise<boolean>;
  read(uri: string): Promise<string>;
  write(uri: string, content: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(uri: string): Promise<void>;
}

export const expoVaultFs: VaultFs = {
  get documentDirectory() { return FileSystem.documentDirectory ?? ''; },
  async exists(uri) { return (await FileSystem.getInfoAsync(uri)).exists; },
  read: (uri) => FileSystem.readAsStringAsync(uri),
  write: (uri, content) => FileSystem.writeAsStringAsync(uri, content),
  move: (from, to) => FileSystem.moveAsync({ from, to }),
  remove: (uri) => FileSystem.deleteAsync(uri, { idempotent: true }),
};

export class LocalVaultStore implements LocalVaultStorage {
  readonly path: string;
  readonly statePath: string;
  private readonly tmpPath: string;

  constructor(private readonly fs: VaultFs = expoVaultFs, private readonly location: VaultLocation = vaultLocation) {
    this.path = fs.documentDirectory + VAULT_FILE_NAME;
    this.statePath = fs.documentDirectory + SYNC_STATE_FILE_NAME;
    this.tmpPath = this.path + '.tmp';
  }

  exists(): Promise<boolean> { return this.fs.exists(this.path); }

  /** Хранилище известно устройству: есть файл или состояние синка помнит файл в Drive (режим «только Drive»). */
  async hasVault(): Promise<boolean> {
    return (await this.exists()) || (await this.readState()).remoteFileId !== null;
  }

  /** Убрать только зашифрованный файл (и зеркало в выбранной папке); состояние синка (без секретов) остаётся. */
  async deleteVault(): Promise<void> {
    await this.fs.remove(this.path);
    await this.fs.remove(this.tmpPath);
    await this.location.ready;
    await this.location.folder?.remove().catch(() => this.location.onLost());
  }

  /** Содержимое файла или null, если хранилища ещё нет. Источник правды — всегда приватная копия. */
  async read(): Promise<string | null> {
    if (await this.fs.exists(this.path)) return this.fs.read(this.path);
    // Сбой между удалением старого файла и переносом: полностью записанный tmp — самая свежая копия.
    if (await this.fs.exists(this.tmpPath)) {
      await this.fs.move(this.tmpPath, this.path);
      return this.fs.read(this.path);
    }
    return null;
  }

  /** Атомарная запись в приватную папку, затем зеркало в выбранную папку. Сбой зеркала не ошибка записи и приватную копию не трогает. */
  async write(json: string): Promise<void> {
    await this.writeAtomic(this.path, this.tmpPath, json);
    await this.location.ready;
    await this.location.folder?.write(json).catch(() => this.location.onLost());
  }

  /**
   * Сменить папку зеркала (null — зеркала нет): пишем текущую копию в новую, читаем обратно и сверяем, только потом
   * удаляем старый файл. Приватная копия не меняется; ошибка — зеркало остаётся прежним.
   */
  async switchMirror(target: ExternalVaultFolder | null): Promise<void> {
    await this.location.ready;
    const old = this.location.folder;
    if (target === old) return;
    const json = await this.read();
    if (target && json !== null) {
      await target.write(json);
      if ((await target.read()) !== json) throw new Error('verify failed');
    }
    this.location.folder = target;
    await old?.remove().catch(() => undefined);   // не вышло удалить — лишний зашифрованный файл, данные целы
  }

  /**
   * Приватной копии нет (переустановка, очистка данных), а в папке лежит файл: проверить и принять его.
   * Проверка — разбор JSON и формат/версия; реальное открытие произойдёт при вводе мастер-пароля.
   */
  async importFrom(source: ExternalVaultFolder): Promise<'imported' | 'none' | 'invalid'> {
    if ((await this.read()) !== null) return 'none';
    const json = await source.read();
    if (json === null) return 'none';
    try {
      const f: unknown = JSON.parse(json);
      if (typeof f !== 'object' || f === null || (f as { format?: unknown }).format !== 'sanduq' ||
          ![1, 2, 3].includes((f as { version?: unknown }).version as number)) return 'invalid';
    } catch { return 'invalid'; }
    await this.writeAtomic(this.path, this.tmpPath, json);
    return 'imported';
  }

  /** Состояние синка. Нет файла или он испорчен — пустое (следующий синк скачает и сольёт: безопасно). */
  async readState(): Promise<SyncState> {
    try {
      if (!(await this.fs.exists(this.statePath))) return EMPTY_SYNC_STATE;
      const raw: unknown = JSON.parse(await this.fs.read(this.statePath));
      if (typeof raw !== 'object' || raw === null) return EMPTY_SYNC_STATE;
      const r = raw as Record<string, unknown>;
      const rot = r.rotation as { uploadedAt?: unknown; purge?: unknown } | null | undefined;
      const rotation = rot && typeof rot === 'object' && typeof rot.purge === 'boolean'
        ? { uploadedAt: typeof rot.uploadedAt === 'number' ? rot.uploadedAt : null, purge: rot.purge } : null;
      return {
        remoteFileId: typeof r.remoteFileId === 'string' ? r.remoteFileId : null,
        lastSyncedVersion: typeof r.lastSyncedVersion === 'number' && Number.isSafeInteger(r.lastSyncedVersion)
          ? r.lastSyncedVersion : null,
        lastSyncedAt: typeof r.lastSyncedAt === 'string' ? r.lastSyncedAt : null,
        dirty: r.dirty === true,
        ...(rotation ? { rotation } : {}),
      };
    } catch {
      return EMPTY_SYNC_STATE;
    }
  }

  writeState(state: SyncState): Promise<void> {
    return this.writeAtomic(this.statePath, this.statePath + '.tmp', JSON.stringify(state, null, 2));
  }

  private async writeAtomic(path: string, tmpPath: string, content: string): Promise<void> {
    try {
      await this.fs.write(tmpPath, content);
      try {
        await this.fs.move(tmpPath, path);   // rename заменяет файл (Android, iOS)
      } catch (e) {
        // Платформа не заменяет существующий файл: убираем старый и повторяем (tmp уже целиком записан).
        if (!(await this.fs.exists(path))) throw e;
        await this.fs.remove(path);
        await this.fs.move(tmpPath, path);
      }
    } catch (e) {
      // tmp оставляем, если основного файла уже нет: это единственная копия (её подберёт read()).
      if (await this.fs.exists(path).catch(() => false)) await this.fs.remove(tmpPath).catch(() => undefined);
      throw e;
    }
  }

  async delete(): Promise<void> {
    await this.deleteVault();
    await this.fs.remove(this.statePath);
  }
}
