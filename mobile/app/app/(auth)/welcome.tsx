import { useState } from 'react';
import { router } from 'expo-router';
import { syncController } from '../../src/sync/runtime';
import { Body, Button, Screen, Title } from '../../src/ui/components';
import { NO_REMOTE_HINT, SIGN_IN_FAILED_TEXT } from '../../src/ui/syncText';

export default function Welcome() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const openFromDrive = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await syncController.signInAndProbe();
      if (!r.ok) setMessage(SIGN_IN_FAILED_TEXT[r.reason]);
      else if (r.hasRemote) router.push('/open-remote');
      else setMessage(NO_REMOTE_HINT);
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title onLongPress={() => router.push('/selfcheck')}>Sanduq</Title>
      <Body muted>Личный менеджер паролей. Данные шифруются на устройстве мастер-паролем и никуда не отправляются в открытом виде.</Body>
      <Button title="Создать хранилище" onPress={() => router.push('/create')} />
      <Button title="Войти в Google и открыть хранилище из Drive" secondary busy={busy} onPress={() => void openFromDrive()} />
      {message ? <Body muted>{message}</Body> : null}
    </Screen>
  );
}
