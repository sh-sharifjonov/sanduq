// Буфер обмена с автоочисткой (SECURITY.md): через 30 с очищаем, но только если там всё ещё наш текст.
// Маркеры «конфиденциально» (Android 13+ IS_SENSITIVE, iOS localOnly + expirationDate) ставит локальный модуль
// sanduq-clipboard; без него (jest, Expo Go) — обычный expo-clipboard.
import * as ExpoClipboard from 'expo-clipboard';
import { SanduqClipboardNative, type SensitiveClipboardNative } from '../../modules/sanduq-clipboard';

export const CLIPBOARD_CLEAR_MS = 30_000;

/** Текст toast после копирования пароля (UI.md: «Пароль скопирован · очистится через 30 с»). */
export const COPIED_TEXT = `Пароль скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

export interface ClipboardApi {
  get(): Promise<string>;
  set(text: string): Promise<void>;
}

/** Запись с пометкой «секрет»; при отсутствии/сбое нативного модуля — обычная запись expo-clipboard. */
export function createClipboardApi(native: SensitiveClipboardNative | null, expiresInMs = CLIPBOARD_CLEAR_MS): ClipboardApi {
  return {
    get: () => ExpoClipboard.getStringAsync(),
    set: async (text) => {
      if (native) {
        try { await native.setSensitiveStringAsync(text, expiresInMs); return; } catch { /* запасной вариант ниже */ }
      }
      await ExpoClipboard.setStringAsync(text);
    },
  };
}

export const expoClipboard: ClipboardApi = createClipboardApi(SanduqClipboardNative);
/** Метка секрета реально ставится (нативный модуль собран в приложение) — для Настроек → «что поддерживается». */
export const sensitiveClipboardAvailable = SanduqClipboardNative !== null;

export interface SecretClipboard {
  /** Положить текст в буфер и запланировать очистку; новое копирование отменяет прежний таймер. */
  copy(text: string): Promise<void>;
  /** Блокировка: очистить буфер сразу, но только если там всё ещё наш текст; таймер снимается. */
  clearIfOurs(): Promise<void>;
}

export function createSecretClipboard(api: ClipboardApi, delayMs = CLIPBOARD_CLEAR_MS): SecretClipboard {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: string | null = null;   // то, что мы положили последним и ещё не очистили
  const clearIfOurs = async (text: string) => {
    try {
      if ((await api.get()) === text) await api.set('');
    } catch {
      // буфер недоступен (например, приложение в фоне) — тихо пропускаем, содержимое не логируем
    }
  };
  return {
    async copy(text) {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      await api.set(text);
      last = text;
      timer = setTimeout(() => {
        timer = null;
        const mine = last;
        last = null;
        if (mine !== null) void clearIfOurs(mine);
      }, delayMs);
    },
    async clearIfOurs() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      const mine = last;
      last = null;
      if (mine !== null) await clearIfOurs(mine);
    },
  };
}

export const secretClipboard = createSecretClipboard(expoClipboard);
