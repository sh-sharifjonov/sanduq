import { router } from 'expo-router';
import { Body, Button, Screen, Title } from '../../src/ui/components';

export default function Welcome() {
  return (
    <Screen>
      <Title onLongPress={() => router.push('/selfcheck')}>Sanduq</Title>
      <Body muted>Личный менеджер паролей. Данные шифруются на устройстве мастер-паролем и никуда не отправляются в открытом виде.</Body>
      <Button title="Создать хранилище" onPress={() => router.push('/create')} />
    </Screen>
  );
}
