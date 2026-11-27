// Состояние сессии. Vault живёт только в памяти (без persist): закрыли приложение — заблокировано.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import {
  Vault, DEFAULT_KDF, WrongPasswordError, VaultFormatError, type KdfParams, type Sodium,
} from '../../../core/src/sanduq';
import { LocalVaultStore } from '../sync/LocalVaultStore';
import { MIN_MASTER_PASSWORD_LENGTH } from '../services/passwordStrength';
import { getSodium } from '../services/sodium';

export type AuthError =
  | 'tooShort' | 'mismatch' | 'notConfirmed' | 'wrongPassword' | 'corrupted' | 'noVault' | 'alreadyExists' | 'busy' | 'failed';
export type AuthResult = { ok: true } | { ok: false; error: AuthError };

export interface VaultStoreDeps {
  sodium: () => Promise<Sodium>;
  files: Pick<LocalVaultStore, 'exists' | 'read' | 'write'>;
  kdf: KdfParams;
  /** Дать UI отрисовать индикатор ожидания перед синхронным Argon2. */
  yieldToUi: () => Promise<void>;
}

export interface VaultState {
  vault: Vault | null;
  busy: boolean;
  /** Создать хранилище: пароль ×2, ≥ 12 символов, подтверждение «пароль не восстановить». */
  createVault(password: string, confirm: string, understood: boolean): Promise<AuthResult>;
  unlock(password: string): Promise<AuthResult>;
  lock(): void;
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

    return {
      vault: null,
      busy: false,

      createVault: (password, confirm, understood) => {
        if (password.length < MIN_MASTER_PASSWORD_LENGTH) return Promise.resolve({ ok: false, error: 'tooShort' });
        if (password !== confirm) return Promise.resolve({ ok: false, error: 'mismatch' });
        if (!understood) return Promise.resolve({ ok: false, error: 'notConfirmed' });
        return guarded(async () => {
          if (await deps.files.exists()) return { ok: false, error: 'alreadyExists' };
          const s = await deps.sodium();
          const vault = Vault.create(s, password, deps.kdf);
          await deps.files.write(vault.save());
          set({ vault });
          return { ok: true };
        });
      },

      unlock: (password) => guarded(async () => {
        const json = await deps.files.read();
        if (json === null) return { ok: false, error: 'noVault' };
        const s = await deps.sodium();
        try {
          set({ vault: Vault.open(s, json, password) });
          return { ok: true };
        } catch (e) {
          if (e instanceof WrongPasswordError) return { ok: false, error: 'wrongPassword' };
          if (e instanceof VaultFormatError) return { ok: false, error: 'corrupted' };
          throw e;
        }
      }),

      lock: () => {
        get().vault?.lock();
        set({ vault: null });
      },
    };
  });
}

export const useVaultStore = createVaultStore(defaultDeps);
