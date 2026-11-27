import { Redirect, Stack } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { SyncDialogs } from '../../src/ui/SyncStatus';

export default function VaultLayout() {
  const unlocked = useVaultStore((s) => s.vault !== null);
  if (!unlocked) return <Redirect href="/" />;
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="pick-folder" options={{ presentation: 'modal' }} />
        <Stack.Screen name="generator-sheet" options={{ presentation: 'modal' }} />
      </Stack>
      <SyncDialogs />
    </>
  );
}
