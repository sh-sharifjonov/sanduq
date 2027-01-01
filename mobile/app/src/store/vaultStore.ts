// Состояние сессии. Vault живёт только в памяти (без persist): закрыли приложение — заблокировано.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import {
  Vault, DEFAULT_KDF, WrongPasswordError, VaultFormatError, NoRecoveryCodeError, generateRecoveryCode,
  type EntryDraft, type KdfParams, type Sodium, type VaultEntry, type VaultFolder,
} from '../../../../packages/core/src/sanduq';
import { applyOtpImport, type OtpChoice, type OtpImportResult } from '../../../../packages/core/src/otpImport';
import { restoreFromVersion } from '../../../../packages/core/src/restore';
import type { RemoteVersion } from '../../../../packages/sync/src/syncTypes';
import { refreshIcons, type IconLoader } from '../../../../packages/sync/src/siteIcons';
import { LocalVaultStore } from '../sync/LocalVaultStore';
import { MIN_MASTER_PASSWORD_LENGTH } from '../services/passwordStrength';
import { getSodium } from '../services/sodium';

export type AuthError =
  | 'tooShort' | 'mismatch' | 'notConfirmed' | 'wrongPassword' | 'corrupted' | 'noVault' | 'alreadyExists' | 'busy' | 'failed'
  | 'noRemote' | 'network' | 'driveOffline'
  | 'keyRotated' | 'wrongCode' | 'noRecovery' | 'saveFailed';
/** `recoveryCode` — только что выпущенный код (показать один раз и забыть: в состоянии и на диске его нет). */
export type AuthResult = { ok: true; recoveryCode?: string } | { ok: false; error: AuthError };

/** Что делать со слотом кода восстановления при ротации (ADR 0008 §2). */
export type RecoveryChoice = { mode: 'keep'; code: string } | { mode: 'new' } | { mode: 'none' };
export interface RotateRequest {
  /** Текущий мастер-пароль — подтверждение любой ротации. */
  currentPassword: string;
  /** Новый пароль; без него остаётся прежний (код: создать / новый / удалить). */
  newPassword?: string;
  confirm?: string;
  recovery: RecoveryChoice;
  /** «Удалить старые версии из Google Drive» (ADR 0008, решение 6); по умолчанию — да. */
  purge?: boolean;
}

/** Результат правки: текст ошибки — без данных хранилища (только общая формулировка). */
export type ActionResult<T = void> = { ok: true; value: T } | { ok: false; message: string };
export type { EntryDraft };

export const SAVE_FAILED_TEXT = 'Не удалось сохранить хранилище на устройстве. Изменение осталось только в памяти — повторите.';
export const INVALID_VALUE_TEXT =
  'Недопустимое значение: имя папки — 1–64 символа без «/», вложенность — до 8 уровней.';
export const LOCKED_TEXT = 'Хранилище заблокировано.';
export const MUTATION_FAILED_TEXT = 'Не удалось применить изменение.';

export interface VaultStoreDeps {
  sodium: () => Promise<Sodium>;
  files: Pick<LocalVaultStore, 'exists' | 'read' | 'write'>;
  kdf: KdfParams;
  /** Дать UI отрисовать индикатор ожидания перед синхронным Argon2. */
  yieldToUi: () => Promise<void>;
  /** Записать vault локально и пометить «не загружено в Drive» (SyncController). Без него — просто `files.write`. */
  saveLocal?: (vault: Vault) => Promise<void>;
  /** Ротация: записать, как saveLocal, и поставить отметку ротации (удалить ревизии Drive старше неё, если purge). */
  saveRotated?: (vault: Vault, purge: boolean) => Promise<void>;
  /** Это устройство уже синхронизировалось с Drive (показывать галочку «Удалить старые версии»). */
  driveLinked?: () => Promise<boolean>;
  /** «Локально нет, в Drive есть»: скачать и открыть мастер-паролем; null — в Drive пусто. */
  openRemote?: (password: string) => Promise<Vault | null>;
  /** Режим «только Drive» (настройка «Хранить копию на устройстве» выкл): локального файла нет — берём из Drive. */
  driveOnly?: () => boolean;
  /** Скачать зашифрованный файл из Drive, не сохраняя его; null — в Drive пусто. Бросает при сбое сети. */
  fetchRemoteJson?: () => Promise<string | null>;
  /** Файл в Drive повреждён, локальной копии нет: записать открытую прежнюю версию как неотправленную копию (Drive не меняется). */
  adoptVersion?: (vault: Vault, version: RemoteVersion) => Promise<void>;
  /** Хранилище открыто (создано / разблокировано / открыто из Drive). `notifyChanged` — vault изменён слиянием. */
  onUnlocked?: (vault: Vault, notifyChanged: () => void) => void;
  /** Блокировка: остановить синк, очистить буфер. Вызывается до очистки vault. */
  onLock?: () => void;
  /** Мастер-пароль только что введён и принят (создание / разблокировка / из Drive) — не вызывается при биометрии. */
  onMasterPasswordEntered?: () => void;
  /** Ротация vault key в этой сессии (смена пароля, код, восстановление): заменить копии ключа на устройстве (биометрия). */
  onRotated?: (vault: Vault) => void;
  /** Часы для `passwordEnteredAt` (тесты). */
  now?: () => number;
}

export interface VaultState {
  vault: Vault | null;
  /** Vault изменяется на месте, поэтому подписчикам нужен счётчик версий: растёт после каждой правки. */
  rev: number;
  busy: boolean;
  /**
   * Когда в этой сессии был введён мастер-пароль; null — сессия открыта биометрией (или заблокировано).
   * Срок биометрии (7 дней) считается от этой метки: войдя по биометрии, его нельзя продлить, не введя пароль.
   */
  passwordEnteredAt: number | null;
  /** Создать хранилище: пароль ×2, ≥ 12 символов, подтверждение «пароль не восстановить». */
  createVault(password: string, confirm: string, understood: boolean, withRecovery?: boolean): Promise<AuthResult>;
  unlock(password: string): Promise<AuthResult>;
  /**
   * Биометрическая разблокировка: сохранённые {key, keyId}. Буфер ключа затирается внутри (даже при ошибке).
   * `keyId` не совпал с `kid` файла (ротация) или файл v1 → 'keyRotated': нужен мастер-пароль (ADR 0008 §3).
   */
  unlockWithKey(key: Uint8Array, keyId: string): Promise<AuthResult>;
  /** Любое изменение слотов = ротация vault key (ADR 0008 §1). Код возвращается в `recoveryCode`, если выпущен новый. */
  rotate(req: RotateRequest): Promise<AuthResult>;
  /** «Забыли пароль?»: открыть кодом, обязательный новый пароль, ротация с новым кодом (решение 4). */
  recoverWithCode(code: string, newPassword: string, confirm: string, purge?: boolean): Promise<AuthResult>;
  driveLinked(): Promise<boolean>;
  /** Копия vault key для хранилища ОС (включение биометрии). Вызывающий затирает её сам. null — заблокировано. */
  exportVaultKey(): Uint8Array | null;
  /** Первый запуск на устройстве: хранилище уже есть в Drive (вход в Google выполнен). */
  openFromDrive(password: string): Promise<AuthResult>;
  /** Единственная копия — файл в Drive: если он не открылся, помогут прошлые версии, а не локальный файл. */
  onlyInDrive(): Promise<boolean>;
  /** Продолжить с прежней версией, открытой паролем (`SyncController.openVersion`). При ошибке версия заблокирована. */
  adoptVersion(version: RemoteVersion, vault: Vault): Promise<AuthResult>;
  /** Вернуть записи `ids` из прежней версии обычными правками; значение — сколько возвращено. */
  restoreEntries(version: Vault, ids: string[]): Promise<ActionResult<number>>;
  lock(): void;
  /** Загрузить недостающие иконки сайтов (ADR 0010). Во время загрузки повторный вызов ничего не делает. */
  loadIcons(load: IconLoader, allowed: () => boolean): Promise<void>;
  addEntry(draft: EntryDraft): Promise<ActionResult<VaultEntry>>;
  updateEntry(entry: VaultEntry): Promise<ActionResult<VaultEntry>>;
  /** В корзину на 30 дней (ADR 0013); undefined в restoreEntry — записи там уже нет. */
  trashEntry(id: string): Promise<ActionResult>;
  restoreEntry(id: string): Promise<ActionResult<VaultEntry | undefined>>;
  /** Удалить навсегда. */
  deleteEntry(id: string): Promise<ActionResult>;
  emptyTrash(): Promise<ActionResult>;
  /** Записать коды 2FA в записи (ADR 0016); ключ, который уже есть, не заменяется. */
  importOtp(choices: readonly OtpChoice[]): Promise<ActionResult<OtpImportResult>>;
  moveEntry(id: string, folderId: string): Promise<ActionResult<VaultEntry>>;
  addFolder(name: string, parentId?: string): Promise<ActionResult<VaultFolder>>;
  renameFolder(id: string, name: string): Promise<ActionResult<VaultFolder>>;
  deleteFolder(id: string): Promise<ActionResult>;
}

// Argon2 в react-native-libsodium синхронный (JSI) и блокирует JS-поток на время вычисления.
// Поэтому busy=true выставляется и ждём кадр отрисовки до вызова; сам спиннер во время вычисления
// может замирать — это известное ограничение (docs: ROADMAP, замер Argon2).
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 50));

export const defaultDeps: VaultStoreDeps = {
  sodium: getSodium,
  files: new LocalVaultStore(),
  kdf: DEFAULT_KDF,
  yieldToUi,
};

/** `kid` файла v2–v4 без расшифровки; null — v1 или не разобрать. */
function fileKeyId(json: string): string | null {
  try {
    const v = JSON.parse(json) as { version?: unknown; kid?: unknown };
    return v.version !== 1 && typeof v.kid === 'string' ? v.kid : null;
  } catch { return null; }
}

export function createVaultStore(deps: VaultStoreDeps): UseBoundStore<StoreApi<VaultState>> {
  return create<VaultState>((set, get) => {
    // Общая обвязка: busy-флаг, повторный вызов игнорируется, vault не светится в ошибках.
    async function guarded(work: () => Promise<AuthResult>): Promise<AuthResult> {
      if (get().busy) return { ok: false, error: 'busy' };
      set({ busy: true });
      try {
        await deps.yieldToUi();
        return await work();
      } catch {
        return { ok: false, error: 'failed' };   // текст исключения не пробрасываем: в нём могут быть данные
      } finally {
        set({ busy: false });
      }
    }

    const saveLocal = (vault: Vault) => deps.saveLocal ? deps.saveLocal(vault) : deps.files.write(vault.save());
    const saveRotated = (vault: Vault, purge: boolean) => deps.saveRotated ? deps.saveRotated(vault, purge) : saveLocal(vault);
    /** Файл для открытия: локальный (в т.ч. неотправленные правки) или, в режиме «только Drive», из Drive. */
    async function readJson(): Promise<{ json: string } | { error: AuthError }> {
      const local = await deps.files.read();
      if (local !== null) return { json: local };
      if (!deps.driveOnly?.() || !deps.fetchRemoteJson) return { error: 'noVault' };
      let remote: string | null;
      try { remote = await deps.fetchRemoteJson(); } catch { return { error: 'driveOffline' }; }
      return remote === null ? { error: 'noRemote' } : { json: remote };
    }
    const notifyChanged = () => set((st) => ({ rev: st.rev + 1 }));
    const opened = (vault: Vault, byPassword = true) => {
      set({ vault, passwordEnteredAt: byPassword ? (deps.now ?? Date.now)() : null });
      if (byPassword) deps.onMasterPasswordEntered?.();
      deps.onUnlocked?.(vault, notifyChanged);
    };

    // Любая правка: мутация в памяти → vault.save() → LocalVaultStore. Единственное место записи на диск.
    async function mutate<T>(change: (vault: Vault) => T): Promise<ActionResult<T>> {
      const vault = get().vault;
      if (!vault || vault.isLocked) return { ok: false, message: LOCKED_TEXT };
      let value: T;
      try {
        value = change(vault);
      } catch (e) {
        return { ok: false, message: e instanceof RangeError ? INVALID_VALUE_TEXT : MUTATION_FAILED_TEXT };
      }
      set((st) => ({ rev: st.rev + 1 }));
      try {
        await saveLocal(vault);
      } catch {
        return { ok: false, message: SAVE_FAILED_TEXT };
      }
      return { ok: true, value };
    }

    return {
      vault: null,
      passwordEnteredAt: null,
      rev: 0,
      busy: false,

      createVault: (password, confirm, understood, withRecovery = false) => {
        if (password.length < MIN_MASTER_PASSWORD_LENGTH) return Promise.resolve({ ok: false, error: 'tooShort' });
        if (password !== confirm) return Promise.resolve({ ok: false, error: 'mismatch' });
        if (!understood) return Promise.resolve({ ok: false, error: 'notConfirmed' });
        return guarded(async () => {
          if (await deps.files.exists()) return { ok: false, error: 'alreadyExists' };
          const s = await deps.sodium();
          const recoveryCode = withRecovery ? generateRecoveryCode(s) : undefined;
          const vault = Vault.create(s, password, deps.kdf, undefined, recoveryCode);
          await saveLocal(vault);
          opened(vault);
          return recoveryCode === undefined ? { ok: true } : { ok: true, recoveryCode };
        });
      },

      unlock: (password) => guarded(async () => {
        const r = await readJson();
        if ('error' in r) return { ok: false, error: r.error };
        const s = await deps.sodium();
        try {
          opened(Vault.open(s, r.json, password));
          return { ok: true };
        } catch (e) {
          if (e instanceof WrongPasswordError) return { ok: false, error: 'wrongPassword' };
          if (e instanceof VaultFormatError) return { ok: false, error: 'corrupted' };
          throw e;
        }
      }),

      unlockWithKey: (key, keyId) => guarded(async () => {
        const s = await deps.sodium();
        try {
          const r = await readJson();
          if ('error' in r) return { ok: false, error: r.error };
          // kid читается без расшифровки: устаревший ключ (после ротации) или файл v1 — только пароль.
          if (fileKeyId(r.json) !== keyId) return { ok: false, error: 'keyRotated' };
          opened(Vault.openWithKey(s, r.json, key), false);
          return { ok: true };
        } catch (e) {
          if (e instanceof VaultFormatError) return { ok: false, error: 'corrupted' };   // ключ не подошёл
          throw e;
        } finally {
          s.memzero(key);
        }
      }),

      exportVaultKey: () => {
        const v = get().vault;
        return v && !v.isLocked ? v.exportVaultKey() : null;
      },

      rotate: (req) => {
        const vault = get().vault;
        if (!vault || vault.isLocked) return Promise.resolve({ ok: false, error: 'failed' });
        if (req.newPassword !== undefined) {
          if (req.newPassword.length < MIN_MASTER_PASSWORD_LENGTH) return Promise.resolve({ ok: false, error: 'tooShort' });
          if (req.newPassword !== req.confirm) return Promise.resolve({ ok: false, error: 'mismatch' });
        }
        return guarded(async () => {
          const s = await deps.sodium();
          try {   // подтверждение текущим паролем: открываем копию текущего файла
            Vault.open(s, vault.save(), req.currentPassword).lock();
          } catch (e) {
            if (e instanceof WrongPasswordError) return { ok: false, error: 'wrongPassword' };
            throw e;
          }
          let code: string | null = null;
          if (req.recovery.mode === 'keep') {
            if (!vault.hasRecoveryCode) return { ok: false, error: 'noRecovery' };
            if (!vault.checkRecoveryCode(req.recovery.code)) return { ok: false, error: 'wrongCode' };
            code = req.recovery.code;
          }
          const issued = req.recovery.mode === 'new' ? generateRecoveryCode(s) : undefined;
          vault.rotate(req.newPassword ?? req.currentPassword, issued ?? code);
          notifyChanged();
          set({ passwordEnteredAt: (deps.now ?? Date.now)() });
          // Ротация уже в памяти, и синк (notifyChanged) сохранит её позже: при сбое записи код всё равно показываем,
          // иначе файл уйдёт с кодом восстановления, которого пользователь не видел.
          try { await saveRotated(vault, req.purge ?? true); } catch { /* повтор — следующее сохранение / синк */ }
          deps.onRotated?.(vault);
          return issued === undefined ? { ok: true } : { ok: true, recoveryCode: issued };
        });
      },

      driveLinked: () => deps.driveLinked?.() ?? Promise.resolve(false),

      recoverWithCode: (code, newPassword, confirm, purge = true) => {
        if (newPassword.length < MIN_MASTER_PASSWORD_LENGTH) return Promise.resolve({ ok: false, error: 'tooShort' });
        if (newPassword !== confirm) return Promise.resolve({ ok: false, error: 'mismatch' });
        return guarded(async () => {
          const r = await readJson();
          if ('error' in r) return { ok: false, error: r.error };
          const s = await deps.sodium();
          let vault: Vault;
          try {
            vault = Vault.openWithRecoveryCode(s, r.json, code);
          } catch (e) {
            if (e instanceof RangeError) return { ok: false, error: 'wrongCode' };   // формат кода — до Argon2
            if (e instanceof NoRecoveryCodeError) return { ok: false, error: 'noRecovery' };
            if (e instanceof WrongPasswordError) return { ok: false, error: 'wrongCode' };
            if (e instanceof VaultFormatError) return { ok: false, error: 'corrupted' };
            throw e;
          }
          const recoveryCode = generateRecoveryCode(s);
          try {
            vault.rotate(newPassword, recoveryCode);
            await saveRotated(vault, purge);
          } catch {
            vault.lock();
            return { ok: false, error: 'saveFailed' };
          }
          opened(vault);
          deps.onRotated?.(vault);
          return { ok: true, recoveryCode };
        });
      },

      openFromDrive: (password) => guarded(async () => {
        if (!deps.openRemote) return { ok: false, error: 'failed' };
        if (await deps.files.exists()) return { ok: false, error: 'alreadyExists' };   // локальный файл не перезаписываем
        try {
          const vault = await deps.openRemote(password);
          if (vault === null) return { ok: false, error: 'noRemote' };
          opened(vault);
          return { ok: true };
        } catch (e) {
          if (e instanceof WrongPasswordError) return { ok: false, error: 'wrongPassword' };
          if (e instanceof VaultFormatError) return { ok: false, error: 'corrupted' };
          if (e instanceof Error && e.name === 'RemoteStorageError') return { ok: false, error: 'network' };
          throw e;
        }
      }),

      onlyInDrive: async () => !(await deps.files.exists()),

      adoptVersion: (version, vault) => guarded(async () => {
        try {
          if (!deps.adoptVersion) throw new Error('No sync.');
          await deps.adoptVersion(vault, version);
        } catch {
          vault.lock();
          return { ok: false, error: 'saveFailed' };
        }
        opened(vault);
        return { ok: true };
      }),

      lock: () => {
        deps.onLock?.();
        get().vault?.lock();
        set({ vault: null, rev: 0, passwordEnteredAt: null });
      },

      loadIcons: async (load, allowed) => {
        const vault = get().vault;
        if (vault && await refreshIcons(vault, load, () => get().vault === vault && allowed())) await mutate(() => undefined);
      },

      addEntry: (draft) => mutate((v) => v.add(draft)),
      updateEntry: (entry) => mutate((v) => v.update(entry)),
      trashEntry: (id) => mutate((v) => v.trash(id)),
      restoreEntry: (id) => mutate((v) => v.restore(id)),
      deleteEntry: (id) => mutate((v) => v.delete(id)),
      emptyTrash: () => mutate((v) => v.emptyTrash()),
      importOtp: (choices) => mutate((v) => applyOtpImport(v, choices)),
      moveEntry: (id, folderId) => mutate((v) => v.moveEntry(id, folderId)),
      addFolder: (name, parentId = '') => mutate((v) => v.addFolder(name, parentId)),
      renameFolder: (id, name) => mutate((v) => v.renameFolder(id, name)),
      deleteFolder: (id) => mutate((v) => v.deleteFolder(id)),
      restoreEntries: (version, ids) => mutate((v) => restoreFromVersion(v, version, ids)),
    };
  });
}

export const useVaultStore = createVaultStore(defaultDeps);
