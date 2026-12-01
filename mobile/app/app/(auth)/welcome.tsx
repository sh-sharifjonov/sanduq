import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { syncController } from '../../src/sync/runtime';
import { Body, Button, Screen } from '../../src/ui/components';
import { Logo, Wordmark } from '../../src/ui/Brand';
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
      <View style={{ alignItems: 'center', gap: 16, paddingTop: 72, paddingBottom: 12 }}>
        <Logo size={96} />
        <Wordmark size={26} mark={false} onLongPress={() => router.push('/selfcheck')} />
      </View>
      <Body muted>Личный менеджер паролей. Данные шифруются на устройстве мастер-паролем и никуда не отправляются в открытом виде.</Body>
      <Button title="Создать хранилище" onPress={() => router.push('/create')} />
      <Button title="Войти в Google и открыть хранилище из Drive" secondary busy={busy} onPress={() => void openFromDrive()} />
      {message ? <Body muted>{message}</Body> : null}
    </Screen>
  );
}
