import { useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, MasterPasswordField, Screen, Title } from '../../src/ui/components';
import { authErrorText } from '../../src/ui/messages';

/** Первый запуск «локально нет, в Drive есть»: мастер-пароль → скачать → открыть → сохранить локально. */
export default function OpenRemote() {
  const busy = useVaultStore((s) => s.busy);
  const openFromDrive = useVaultStore((s) => s.openFromDrive);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const r = await openFromDrive(password);
    if (r.ok) { setPassword(''); router.replace('/vault'); } else setError(authErrorText[r.error]);
  };

  return (
    <Screen>
      <Title>Хранилище из Drive</Title>
      <Body muted>Введите мастер-пароль хранилища, найденного в вашем Google Drive.</Body>
      <MasterPasswordField label="Мастер-пароль" autoFocus value={password} onChangeText={setPassword}
        editable={!busy} onSubmitEditing={submit} textContentType="password" />
      {error && <Body danger>{error}</Body>}
      <Button title="Открыть" onPress={submit} busy={busy} disabled={password.length === 0} />
      {busy && <Body muted>Загрузка и проверка пароля…</Body>}
    </Screen>
  );
}
