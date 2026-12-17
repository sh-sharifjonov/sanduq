import { Redirect, Stack } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { SyncDialogs } from '../../src/ui/SyncStatus';
import { DialogHost } from '../../src/ui/Dialogs';

export default function VaultLayout() {
  const unlocked = useVaultStore((s) => s.vault !== null);
  if (!unlocked) return <Redirect href="/" />;
  // Хост диалогов здесь, а не в корне: его Modal должен быть над formSheet/fullScreenModal (iOS). Блокировка размонтирует его.
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="entry/[id]" options={{
          presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [0.92], sheetCornerRadius: 28,
        }} />
        <Stack.Screen name="entry/edit" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="kit" options={{ gestureEnabled: false }} />
        <Stack.Screen name="pick-folder" options={{ presentation: 'modal' }} />
      </Stack>
      <SyncDialogs />
      <DialogHost />
    </>
  );
}
