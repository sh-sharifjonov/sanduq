import { Tabs, router, type Href } from 'expo-router';
import { BottomBar } from '../../../src/ui/BottomBar';
import type { IconName } from '../../../src/ui/Icon';

const PATHS: Record<string, Href> = { index: '/vault', generator: '/vault/generator', settings: '/vault/settings' };
const ICONS: Record<string, IconName> = { index: 'lock', generator: 'sparkle', settings: 'sliders' };
const LABELS: Record<string, string> = { index: 'Хранилище', generator: 'Генератор', settings: 'Настройки' };

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state }) => (
        <BottomBar
          items={state.routes.map((r, i) => ({
            key: r.key, label: LABELS[r.name] ?? r.name, icon: ICONS[r.name], focused: state.index === i,
            onPress: () => router.navigate(PATHS[r.name] ?? '/vault'),
          }))} />
      )}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="generator" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
