import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { installSync } from '../src/sync/runtime';

installSync();   // сохранения идут через движок синка, разблокировка запускает синк, блокировка — гасит

export default function RootLayout() {
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
