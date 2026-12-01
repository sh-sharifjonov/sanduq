import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Logo, MARK_BG } from './Brand';
import { screenGuard as platformGuard, type ScreenGuard } from '../services/screenGuard';

/** Хук: true, пока AppState не active (inactive/background). Подписка ставится до первого рендера. */
export function useAppInactive(appState: Pick<typeof AppState, 'addEventListener' | 'currentState'> = AppState): boolean {
  const [inactive, setInactive] = useState(appState.currentState === 'inactive' || appState.currentState === 'background');
  useEffect(() => {
    const sub = appState.addEventListener('change', (s) => setInactive(s === 'inactive' || s === 'background'));
    return () => sub.remove();
  }, [appState]);
  return inactive;
}

/** Заглушка в цвет бренда поверх всего приложения, пока оно не active (iOS: переключатель приложений). */
export function PrivacyCover({ guard = platformGuard }: { guard?: ScreenGuard }) {
  const inactive = useAppInactive();
  if (!guard.coversWhenInactive || !inactive) return null;
  return (
    <View testID="privacy-cover" style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: MARK_BG }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Logo size={96} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Цвет фона знака (MARK_BG): заглушка сливается со знаком — виден только логотип.
  cover: { alignItems: 'center', justifyContent: 'center', zIndex: 1000, elevation: 1000 },
});
