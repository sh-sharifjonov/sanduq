import { useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { View } from 'react-native';
import { Body, Button, MasterPasswordField, Screen, Txt } from '../../src/ui/components';
import { Logo } from '../../src/ui/Brand';
import { authErrorText } from '../../src/ui/messages';

export default function Unlock() {
  const busy = useVaultStore((s) => s.busy);
  const unlock = useVaultStore((s) => s.unlock);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const r = await unlock(password);
    if (r.ok) { setPassword(''); router.replace('/vault'); } else setError(authErrorText[r.error]);
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 56, paddingBottom: 16 }}>
        <Logo size={80} />
        <Txt weight="bold" size={26} onLongPress={() => router.push('/selfcheck')} accessibilityRole="header">С возвращением</Txt>
        <Txt tone="muted">Хранилище заблокировано</Txt>
      </View>
      <MasterPasswordField label="Мастер-пароль" autoFocus value={password} onChangeText={setPassword}
        editable={!busy} onSubmitEditing={submit} textContentType="password" />
      {error && <Body danger>{error}</Body>}
      <Button title="Открыть" icon="lock" onPress={submit} busy={busy} disabled={password.length === 0} />
      {busy && <Body muted>Проверка пароля…</Body>}
    </Screen>
  );
}
