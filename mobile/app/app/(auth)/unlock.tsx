import { useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, Field, Screen, Title } from '../../src/ui/components';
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
      <Title onLongPress={() => router.push('/selfcheck')}>Sanduq</Title>
      <Field label="Мастер-пароль" secureTextEntry autoFocus value={password} onChangeText={setPassword}
        editable={!busy} onSubmitEditing={submit} textContentType="password" />
      {error && <Body danger>{error}</Body>}
      <Button title="Открыть" onPress={submit} busy={busy} disabled={password.length === 0} />
      {busy && <Body muted>Проверка пароля…</Body>}
    </Screen>
  );
}
