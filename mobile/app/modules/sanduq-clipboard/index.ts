// JS-обёртка локального Expo-модуля sanduq-clipboard. Нативный модуль необязателен: в jest и Expo Go его нет —
// тогда `SanduqClipboardNative === null`, и clipboard.ts использует expo-clipboard.
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface SensitiveClipboardNative {
  /**
   * Положить текст в буфер с пометкой «конфиденциально».
   * Android 13+: `ClipDescription.EXTRA_IS_SENSITIVE` (скрывает превью в системе); ниже — обычный буфер.
   * iOS: `UIPasteboard.setItems(..., options: [.localOnly: true, .expirationDate: now + expiresInMs])`.
   */
  setSensitiveStringAsync(text: string, expiresInMs: number): Promise<void>;
}

export const SanduqClipboardNative: SensitiveClipboardNative | null =
  requireOptionalNativeModule<SensitiveClipboardNative>('SanduqClipboard');
