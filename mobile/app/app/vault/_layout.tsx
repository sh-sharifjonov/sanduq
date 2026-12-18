import { Redirect, Stack } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { SyncDialogs } from '../../src/ui/SyncStatus';
import { DialogHost } from '../../src/ui/Dialogs';
import { VaultLayers } from '../../src/ui/VaultLayers';

export default function VaultLayout() {
  const unlocked = useVaultStore((s) => s.vault !== null);
  if (!unlocked) return <Redirect href="/" />;
  // Карточка записи, редактор, выбор папки и диалоги — слои в том же окне (src/ui/motion.tsx), не маршруты: блокировка их размонтирует.
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="kit" options={{ gestureEnabled: false }} />
      </Stack>
      <VaultLayers />
      <SyncDialogs />
      <DialogHost />
    </>
  );
}
