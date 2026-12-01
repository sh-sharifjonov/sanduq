import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { installSync } from '../src/sync/runtime';
import { fontFiles, useTheme } from '../src/ui/theme';

installSync();   // сохранения идут через движок синка, разблокировка запускает синк, блокировка — гасит

export default function RootLayout() {
  const t = useTheme();
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  // Шрифты — локальные ассеты: ждём загрузки, чтобы не мигал системный шрифт. При ошибке — системный (приложение важнее шрифта).
  if (!fontsLoaded && !fontError) return null;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />
    </>
  );
}
