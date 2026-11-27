import { Redirect, Stack } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';

export default function VaultLayout() {
  const unlocked = useVaultStore((s) => s.vault !== null);
  if (!unlocked) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
