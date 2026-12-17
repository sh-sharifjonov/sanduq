import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { syncController } from '../../src/sync/runtime';
import { Body, Button, Screen, Txt } from '../../src/ui/components';
import { Logo, Wordmark } from '../../src/ui/Brand';
import { NO_REMOTE_HINT, SIGN_IN_FAILED_TEXT } from '../../src/ui/syncText';
import { radius, useTheme } from '../../src/ui/theme';

export default function Welcome() {
  const t = useTheme();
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
      <Wordmark size={26} mark={false} onLongPress={() => router.push('/selfcheck')} />
      <View style={[s.hero, { backgroundColor: t.hero }]}>
        <View pointerEvents="none" style={[s.ring, { borderColor: t.accent }]} />
        <View pointerEvents="none" style={[s.dot, { backgroundColor: t.accent }]} />
        <Logo size={76} />
        <Txt size={20} weight="semibold" style={{ color: t.onHero, lineHeight: 28 }}>
          Личный менеджер паролей. Данные шифруются на устройстве мастер-паролем и никуда не отправляются в открытом виде.
        </Txt>
      </View>
      <View style={s.actions}>
        <Button title="Создать хранилище" onPress={() => router.push('/create')} />
        <Button title="Войти в Google и открыть хранилище из Drive" secondary busy={busy} onPress={() => void openFromDrive()} />
        {message ? <Body muted>{message}</Body> : null}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { flex: 1, borderRadius: radius.sheet, padding: 24, justifyContent: 'space-between', overflow: 'hidden' },
  ring: { position: 'absolute', right: -90, top: -70, width: 300, height: 300, borderRadius: 150, borderWidth: 46, opacity: 0.1 },
  dot: { position: 'absolute', right: 40, top: 150, width: 70, height: 70, borderRadius: 35, opacity: 0.1 },
  actions: { gap: 10, paddingBottom: 12 },
});
