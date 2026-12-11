// Место локальной копии: по умолчанию — приватная папка приложения; на Android пользователь может выбрать папку (SAF).
// Платформенная часть (FolderFs) — folderFs.android.ts; здесь только логика и фейкуемый интерфейс.
import { VAULT_FILE_NAME } from './fileNames';

/** Минимум SAF-файловой системы (Android). Подменяется в тестах. */
export interface FolderFs {
  readonly available: boolean;
  /** Системный выбор папки; null — отказ. Постоянное разрешение берёт сам модуль. */
  pick(): Promise<string | null>;
  list(dirUri: string): Promise<string[]>;
  create(dirUri: string, fileName: string): Promise<string>;
  read(uri: string): Promise<string>;
  write(uri: string, content: string): Promise<void>;
  remove(uri: string): Promise<void>;
}

/** Файл хранилища в выбранной пользователем папке. SAF не умеет rename: запись идёт прямо в файл (не атомарно). */
export class ExternalVaultFolder {
  constructor(readonly fs: FolderFs, readonly dirUri: string) {}

  private async find(): Promise<string | null> {
    const names = await this.fs.list(this.dirUri);
    return names.find((u) => {
      const d = decodeURIComponent(u);
      return d.endsWith('/' + VAULT_FILE_NAME) || d.endsWith(':' + VAULT_FILE_NAME);
    }) ?? null;
  }
  async exists(): Promise<boolean> { return (await this.find()) !== null; }
  async read(): Promise<string | null> {
    const u = await this.find();
    return u === null ? null : this.fs.read(u);
  }
  async write(json: string): Promise<void> {
    const u = (await this.find()) ?? (await this.fs.create(this.dirUri, VAULT_FILE_NAME));
    await this.fs.write(u, json);
  }
  async remove(): Promise<void> {
    const u = await this.find();
    if (u !== null) await this.fs.remove(u);
  }
}

/** Текущее место (одно на процесс). `ready` — пока настройки не прочитаны, файл не трогаем (иначе «хранилища нет»). */
export interface VaultLocation {
  folder: ExternalVaultFolder | null;
  ready: Promise<void>;
  /** 'read' — папка не отвечает (URI остаётся: можно выдать доступ заново); 'write' — данные ушли в приватную папку. */
  onLost: (kind: 'read' | 'write') => void;
}
export const vaultLocation: VaultLocation = { folder: null, ready: Promise.resolve(), onLost: () => undefined };

/** Короткое имя папки для Настроек: tree/primary%3ADocuments%2FSanduq → Documents/Sanduq. */
export function folderLabel(uri: string): string {
  const tail = decodeURIComponent(uri).split('/tree/')[1] ?? uri;
  return tail.replace(/^[^:]*:/, '') || tail;
}
