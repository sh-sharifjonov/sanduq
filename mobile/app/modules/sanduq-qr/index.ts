// JS-обёртка локального Expo-модуля sanduq-qr (ADR 0016). Только Android; на iOS и в jest `QrScanner === null` — ключ вводится текстом.
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

export interface QrScannerProps {
  style?: StyleProp<ViewStyle>;
  /** Приходит на каждый распознанный кадр: повторы отсеивает экран. */
  onCode: (e: { nativeEvent: { text: string } }) => void;
  /** Камера не запустилась. */
  onFailure: () => void;
}

export const QrScanner: ComponentType<QrScannerProps> | null =
  requireOptionalNativeModule('SanduqQr') ? requireNativeViewManager<QrScannerProps>('SanduqQr') : null;
