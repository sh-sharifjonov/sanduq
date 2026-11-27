// Локальная копия файла хранилища. Запись атомарна: tmp → move.
// Зеркало C# FileLocalVaultStore (Sanduq.Sync).
import * as FileSystem from 'expo-file-system/legacy';

export const VAULT_FILE_NAME = 'vault.sanduq';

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

export class LocalVaultStore {
  readonly path: string;
  private readonly tmpPath: string;

  constructor(private readonly fs: VaultFs = expoVaultFs) {
    this.path = fs.documentDirectory + VAULT_FILE_NAME;
    this.tmpPath = this.path + '.tmp';
  }

  exists(): Promise<boolean> { return this.fs.exists(this.path); }

  /** Содержимое файла или null, если хранилища ещё нет. */
  async read(): Promise<string | null> {
    if (await this.fs.exists(this.path)) return this.fs.read(this.path);
    // Сбой между удалением старого файла и переносом: полностью записанный tmp — самая свежая копия.
    if (await this.fs.exists(this.tmpPath)) {
      await this.fs.move(this.tmpPath, this.path);
      return this.fs.read(this.path);
    }
    return null;
  }

  /** Атомарная запись: пишем во временный файл и переносим поверх основного. */
  async write(json: string): Promise<void> {
    try {
      await this.fs.write(this.tmpPath, json);
      try {
        await this.fs.move(this.tmpPath, this.path);   // rename заменяет файл (Android, iOS)
      } catch (e) {
        // Платформа не заменяет существующий файл: убираем старый и повторяем (tmp уже целиком записан).
        if (!(await this.fs.exists(this.path))) throw e;
        await this.fs.remove(this.path);
        await this.fs.move(this.tmpPath, this.path);
      }
    } catch (e) {
      // tmp оставляем, если основного файла уже нет: это единственная копия (её подберёт read()).
      if (await this.fs.exists(this.path).catch(() => false)) await this.fs.remove(this.tmpPath).catch(() => undefined);
      throw e;
    }
  }

  async delete(): Promise<void> {
    await this.fs.remove(this.path);
    await this.fs.remove(this.tmpPath);
  }
}
