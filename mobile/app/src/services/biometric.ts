// Биометрическая разблокировка (SECURITY.md §4). В защищённом хранилище ОС лежит {kid, key} — vault key и id его
// версии (ADR 0008 §3; НЕ мастер-пароль),
// чтение требует биометрии (`requireAuthentication`), iOS — WhenPasscodeSetThisDeviceOnly.
// Сбрасывается: при смене биометрии (ключ инвалидирован — чтение даёт null/ошибку) и через 7 дней
// после последнего ввода мастер-пароля. Ключ — Uint8Array, затирается после использования, нигде не логируется.
import type { Sodium } from '../../../../packages/core/src/sanduq';

export const BIOMETRIC_KEY_NAME = 'sanduq.vaultKey';
export const BIOMETRIC_META_NAME = 'sanduq.biometricMeta';
export const BIOMETRIC_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Подмножество expo-secure-store. */
export interface SecureStoreLike {
  setItemAsync(key: string, value: string, options?: { requireAuthentication?: boolean; authenticationPrompt?: string; keychainAccessible?: number | string }): Promise<void>;
  getItemAsync(key: string, options?: { requireAuthentication?: boolean; authenticationPrompt?: string }): Promise<string | null>;
  deleteItemAsync(key: string): Promise<void>;
  /** Значение `SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY` (на Android игнорируется). */
  readonly WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: number | string;
}

/** Подмножество expo-local-authentication. */
export interface LocalAuthLike {
  hasHardwareAsync(): Promise<boolean>;
  isEnrolledAsync(): Promise<boolean>;
}

export type BiometricSodium = Pick<Sodium, 'to_base64' | 'from_base64' | 'base64_variants' | 'memzero'>;

export interface BiometricDeps {
  secure: SecureStoreLike;
  auth: LocalAuthLike;
  sodium: () => Promise<BiometricSodium>;
  now: () => number;
  /** 'ios' → «Face ID», иначе «отпечаток» (только для подписей). */
  os: 'ios' | 'android' | 'other';
}

export type BiometricUnlockResult =
  | { ok: true; key: Uint8Array; keyId: string }
  | { ok: false; reason: 'off' | 'expired' | 'canceled' | 'invalidated' | 'failed' };

export interface Biometric {
  /** Устройство умеет и биометрия настроена. */
  isAvailable(): Promise<boolean>;
  /** Включена ли (с учётом срока 7 дней и доступности; просроченное/недоступное сразу сбрасывается). */
  isEnabled(): Promise<boolean>;
  /**
   * Включить после разблокировки мастер-паролем: key копируется, буфер вызывающего остаётся за ним.
   * `passwordEnteredAt` — когда пароль был введён (сессия хранилища); срок 7 дней считается от него, а не от «сейчас»,
   * иначе выключение/включение в сессии, открытой биометрией, продлевало бы срок без пароля.
   */
  enable(key: Uint8Array, keyId: string, passwordEnteredAt: number): Promise<boolean>;
  /**
   * Ротация ключа (смена пароля здесь или принятие чужой ротации с паролем): заменить сохранённый ключ новым.
   * Ничего не делает, если биометрия не включена. Пароль только что введён — срок 7 дней отсчитывается заново.
   */
  replaceKey(key: Uint8Array, keyId: string): Promise<void>;
  /** Запросить биометрию и прочитать ключ. Вызывающий обязан затереть `key`. */
  unlock(promptMessage: string): Promise<BiometricUnlockResult>;
  /** Мастер-пароль только что введён: срок 7 дней отсчитывается заново. */
  notePasswordEntered(): Promise<void>;
  disable(): Promise<void>;
  /** Подпись кнопки: «Войти по отпечатку» / «Войти по Face ID». */
  label(): string;
}

// Пользователь отказался / временная блокировка биометрии: ключ цел, повторить можно позже.
const KEPT = /cancel|lockout|too many|not now|dismiss|timed? ?out|no_?space/i;

export function createBiometric(deps: BiometricDeps): Biometric {
  const { secure, auth } = deps;

  const readMeta = async (): Promise<{ lastPasswordAt: number } | null> => {
    try {
      const raw = await secure.getItemAsync(BIOMETRIC_META_NAME);
      if (raw === null) return null;
      const v: unknown = JSON.parse(raw);
      const at = (v as { lastPasswordAt?: unknown } | null)?.lastPasswordAt;
      return typeof at === 'number' && Number.isFinite(at) ? { lastPasswordAt: at } : null;
    } catch { return null; }
  };
  const writeMeta = (at: number) => secure.setItemAsync(BIOMETRIC_META_NAME, JSON.stringify({ lastPasswordAt: at }));

  const store = async (key: Uint8Array, keyId: string, at: number): Promise<boolean> => {
    const s = await deps.sodium();
    try {
      const b64 = s.to_base64(key, s.base64_variants.ORIGINAL);
      await secure.setItemAsync(BIOMETRIC_KEY_NAME, JSON.stringify({ kid: keyId, key: b64 }), {
        requireAuthentication: true,
        keychainAccessible: secure.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
      });
      await writeMeta(at);
      return true;
    } catch {
      await api.disable();
      return false;
    }
  };

  const api: Biometric = {
    async isAvailable() {
      try { return (await auth.hasHardwareAsync()) && (await auth.isEnrolledAsync()); } catch { return false; }
    },

    async isEnabled() {
      const meta = await readMeta();
      if (!meta) return false;
      const age = deps.now() - meta.lastPasswordAt;
      if (age < 0 || age >= BIOMETRIC_MAX_AGE_MS || !(await api.isAvailable())) {
        await api.disable();
        return false;
      }
      return true;
    },

    async enable(key, keyId, passwordEnteredAt) {
      const age = deps.now() - passwordEnteredAt;
      if (!Number.isFinite(age) || age < 0 || age >= BIOMETRIC_MAX_AGE_MS) return false;
      if (!(await api.isAvailable())) return false;
      return store(key, keyId, passwordEnteredAt);
    },

    async replaceKey(key, keyId) {
      if (await readMeta()) await store(key, keyId, deps.now());
    },

    async unlock(promptMessage) {
      const meta = await readMeta();
      if (!meta) return { ok: false, reason: 'off' };
      const age = deps.now() - meta.lastPasswordAt;
      if (age < 0 || age >= BIOMETRIC_MAX_AGE_MS) { await api.disable(); return { ok: false, reason: 'expired' }; }
      let stored: string | null;
      try {
        stored = await secure.getItemAsync(BIOMETRIC_KEY_NAME, { requireAuthentication: true, authenticationPrompt: promptMessage });
      } catch (e) {
        if (e instanceof Error && KEPT.test(e.message)) return { ok: false, reason: 'canceled' };
        await api.disable();
        return { ok: false, reason: 'invalidated' };
      }
      if (stored === null) { await api.disable(); return { ok: false, reason: 'invalidated' }; }   // биометрия сменилась
      const s = await deps.sodium();
      try {
        // Старый формат (голый base64 ключа, до F2) не разбирается как JSON → сбрасываем, пароль спросим один раз.
        const v = JSON.parse(stored) as { kid?: unknown; key?: unknown };
        if (typeof v.kid !== 'string' || typeof v.key !== 'string') throw new Error('format');
        const key = s.from_base64(v.key, s.base64_variants.ORIGINAL);
        return { ok: true, key, keyId: v.kid };
      } catch {
        await api.disable();
        return { ok: false, reason: 'failed' };
      }
    },

    async notePasswordEntered() {
      if (await readMeta()) { try { await writeMeta(deps.now()); } catch { /* срок просто не продлится */ } }
    },

    async disable() {
      for (const name of [BIOMETRIC_KEY_NAME, BIOMETRIC_META_NAME]) {
        try { await secure.deleteItemAsync(name); } catch { /* уже нет */ }
      }
    },

    label() { return deps.os === 'ios' ? 'Войти по Face ID' : 'Войти по отпечатку'; },
  };
  return api;
}
