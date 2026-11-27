import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, Field, Screen, StrengthMeter, Title } from '../../src/ui/components';
import { authErrorText, NO_RECOVERY_WARNING } from '../../src/ui/messages';
import { MIN_MASTER_PASSWORD_LENGTH } from '../../src/services/passwordStrength';

export default function Create() {
  const busy = useVaultStore((s) => s.busy);
  const createVault = useVaultStore((s) => s.createVault);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const r = await createVault(password, confirm, understood);
    if (r.ok) router.replace('/vault'); else setError(authErrorText[r.error]);
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
        <Title>Новое хранилище</Title>
        <Field label={`Мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`} secureTextEntry
          value={password} onChangeText={setPassword} editable={!busy} textContentType="newPassword" />
        <StrengthMeter password={password} />
        <Field label="Повторите пароль" secureTextEntry value={confirm} onChangeText={setConfirm}
          editable={!busy} onSubmitEditing={submit} textContentType="newPassword" />
        <Body danger>{NO_RECOVERY_WARNING}</Body>
        <Pressable onPress={() => !busy && setUnderstood(!understood)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Switch value={understood} onValueChange={setUnderstood} disabled={busy} />
          <View style={{ flex: 1 }}><Text style={{ fontSize: 15 }}>Я понимаю, что пароль нельзя восстановить</Text></View>
        </Pressable>
        {error && <Body danger>{error}</Body>}
        <Button title="Создать" onPress={submit} busy={busy} />
        {busy && <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body>}
      </ScrollView>
    </Screen>
  );
}
