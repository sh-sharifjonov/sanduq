import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, Screen, Title } from '../../src/ui/components';

// Заглушка: списки, поиск и редактор — следующая задача M4.
export default function VaultHome() {
  const lock = useVaultStore((s) => s.lock);
  return (
    <Screen>
      <Title>Хранилище</Title>
      <Body muted>Хранилище открыто. Список записей появится в следующей версии.</Body>
      <Button title="Заблокировать" secondary onPress={() => { lock(); router.replace('/'); }} />
    </Screen>
  );
}
