import { useEffect } from 'react';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { installOnce } from '../src/sync/runtime';
import { screenGuard } from '../src/services/screenGuard';
import { useSettings } from '../src/store/settingsStore';
import { PrivacyCover } from '../src/ui/PrivacyCover';
import { PortalHost } from '../src/ui/motion';
import { fontFiles, useTheme } from '../src/ui/theme';

installOnce();

export default function RootLayout() {
  const t = useTheme();
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  // Защита экрана (Android FLAG_SECURE) и сохранённые настройки.
  useEffect(() => {
    void useSettings.getState().load();
    void screenGuard.enable().catch(() => undefined);   // сбой защиты не должен ронять приложение; Настройки честно покажут поддержку
  }, []);
  // Шрифты — локальные ассеты: ждём загрузки, чтобы не мигал системный шрифт. При ошибке — системный (приложение важнее шрифта).
  if (!fontsLoaded && !fontError) return null;
  return (
    <>
      <StatusBar style="auto" />
      {/* Слои (листы, страницы, диалоги) — над экранами; заглушка конфиденциальности — над слоями. */}
      <PortalHost>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />
      </PortalHost>
      <PrivacyCover />
    </>
  );
}
