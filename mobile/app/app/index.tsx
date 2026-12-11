import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Redirect } from 'expo-router';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { useVaultStore } from '../src/store/vaultStore';
import { Screen } from '../src/ui/components';

const store = new LocalVaultStore();

/** Первый экран: открытое хранилище → список; есть файл → unlock; иначе Welcome. */
export default function Index() {
  const unlocked = useVaultStore((s) => s.vault !== null);
  const [target, setTarget] = useState<'/welcome' | '/unlock' | null>(null);
  useEffect(() => {
    store.hasVault().then((e) => setTarget(e ? '/unlock' : '/welcome'), () => setTarget('/welcome'));
  }, []);
  if (unlocked) return <Redirect href="/vault" />;
  if (!target) return <Screen><ActivityIndicator /></Screen>;
  return <Redirect href={target} />;
}
