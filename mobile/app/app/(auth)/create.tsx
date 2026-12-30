import { useState } from 'react';
import { useKit } from '../../src/store/kitStore';
import { ScrollView } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, Group, MasterPasswordField, Row, Screen, ScreenHeader, StrengthMeter, Toggle, useScrollPad } from '../../src/ui/components';
import { authErrorText, NO_RECOVERY_WARNING } from '../../src/ui/messages';
import { MIN_MASTER_PASSWORD_LENGTH, MIN_PASSWORD_HINT } from '../../src/services/passwordStrength';

export default function Create() {
  const busy = useVaultStore((s) => s.busy);
  const createVault = useVaultStore((s) => s.createVault);
  const [password, setPassword] = useState('');
  const scrollPad = useScrollPad();
  const [confirm, setConfirm] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [withRecovery, setWithRecovery] = useState(true);   // предлагается по умолчанию, можно отложить (ADR 0008, решение 1)
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const r = await createVault(password, confirm, understood, withRecovery);
    if (!r.ok) { setError(authErrorText[r.error]); return; }
    if (r.recoveryCode) { useKit.getState().show(r.recoveryCode, 'vault'); router.replace('/vault/kit'); } else router.replace('/vault');
  };

  return (
    <Screen bleed>
      <ScreenHeader title="Новое хранилище" onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: scrollPad }} keyboardShouldPersistTaps="handled">
        <Body muted>Придумайте мастер-пароль — единственный ключ к хранилищу. Его не знает никто, даже Sanduq.</Body>
        <MasterPasswordField label={`Мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`}
          placeholder="Мастер-пароль" value={password} onChangeText={setPassword} editable={!busy} textContentType="newPassword" />
        <StrengthMeter password={password} hint={MIN_PASSWORD_HINT} />
        <MasterPasswordField label="Повторите пароль" value={confirm} onChangeText={setConfirm}
          editable={!busy} onSubmitEditing={submit} textContentType="newPassword" />
        <Body danger>{NO_RECOVERY_WARNING}</Body>
        <Group>
          <Row title="Я понимаю, что пароль нельзя восстановить" disabled={busy} onPress={() => setUnderstood(!understood)}
            right={<Toggle accessibilityLabel="Я понимаю, что пароль нельзя восстановить" value={understood} onValueChange={setUnderstood} disabled={busy} />} />
          <Row title="Создать код восстановления (аварийный набор)" disabled={busy} onPress={() => setWithRecovery(!withRecovery)}
            right={<Toggle accessibilityLabel="Создать код восстановления" value={withRecovery} onValueChange={setWithRecovery} disabled={busy} />} />
        </Group>
        {withRecovery ? null : <Body muted>Код можно создать позже в Настройках. Пока его нет, забытый пароль не восстановить.</Body>}
        {error && <Body danger>{error}</Body>}
        <Button title="Создать" onPress={submit} busy={busy} />
        {busy && <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body>}
      </ScrollView>
    </Screen>
  );
}
