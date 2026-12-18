import { Redirect, Stack } from 'expo-router';
import { useTheme } from '../../src/ui/theme';
import { useVaultStore } from '../../src/store/vaultStore';
import { SyncDialogs } from '../../src/ui/SyncStatus';
import { DialogHost } from '../../src/ui/Dialogs';
import { VaultLayers } from '../../src/ui/VaultLayers';

export default function VaultLayout() {
  const t = useTheme();
  const unlocked = useVaultStore((s) => s.vault !== null);
  if (!unlocked) return <Redirect href="/" />;
  // Карточка записи, редактор, выбор папки и диалоги — слои в том же окне (src/ui/motion.tsx), не маршруты: блокировка их размонтирует.
  return (
    <>
      {/* Фон темы: иначе при переходах и смене вкладок просвечивает белый фон стека по умолчанию. */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Screen name="kit" options={{ gestureEnabled: false }} />
      </Stack>
      <VaultLayers />
      <SyncDialogs />
      <DialogHost />
    </>
  );
}
