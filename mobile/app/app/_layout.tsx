import { useEffect } from 'react';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { installAutolock, installSiteIcons, installSync } from '../src/sync/runtime';
import { screenGuard } from '../src/services/screenGuard';
import { useSettings } from '../src/store/settingsStore';
import { PrivacyCover } from '../src/ui/PrivacyCover';
import { PortalHost } from '../src/ui/motion';
import { fontFiles, useTheme } from '../src/ui/theme';

installSync();   // сохранения идут через движок синка, разблокировка запускает синк, блокировка — гасит
installSiteIcons();

export default function RootLayout() {
  const t = useTheme();
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  // Автоблокировка по AppState, защита экрана (Android FLAG_SECURE) и сохранённый таймаут — один раз на процесс.
  useEffect(() => {
    void useSettings.getState().load();
    void screenGuard.enable().catch(() => undefined);   // сбой защиты не должен ронять приложение; Настройки честно покажут поддержку
    return installAutolock();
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
