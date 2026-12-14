import { useState } from 'react';
import { useKit } from '../../src/store/kitStore';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, MasterPasswordField, Screen, StrengthMeter, Title, Txt } from '../../src/ui/components';
import { useTheme } from '../../src/ui/theme';
import { authErrorText, NO_RECOVERY_WARNING } from '../../src/ui/messages';
import { MIN_MASTER_PASSWORD_LENGTH } from '../../src/services/passwordStrength';

export default function Create() {
  const t = useTheme();
  const busy = useVaultStore((s) => s.busy);
  const createVault = useVaultStore((s) => s.createVault);
  const [password, setPassword] = useState('');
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
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
        <Title>Новое хранилище</Title>
        <MasterPasswordField label={`Мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`}
          value={password} onChangeText={setPassword} editable={!busy} textContentType="newPassword" />
        <StrengthMeter password={password} />
        <MasterPasswordField label="Повторите пароль" value={confirm} onChangeText={setConfirm}
          editable={!busy} onSubmitEditing={submit} textContentType="newPassword" />
        <Body danger>{NO_RECOVERY_WARNING}</Body>
        <Pressable onPress={() => !busy && setUnderstood(!understood)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Switch value={understood} onValueChange={setUnderstood} disabled={busy}
            trackColor={{ false: t.border, true: t.accent }} thumbColor={t.panel} />
          <View style={{ flex: 1 }}><Txt>Я понимаю, что пароль нельзя восстановить</Txt></View>
        </Pressable>
        <Pressable onPress={() => !busy && setWithRecovery(!withRecovery)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Switch accessibilityLabel="Создать код восстановления" value={withRecovery} onValueChange={setWithRecovery} disabled={busy}
            trackColor={{ false: t.border, true: t.accent }} thumbColor={t.panel} />
          <View style={{ flex: 1 }}><Txt>Создать код восстановления (аварийный набор)</Txt></View>
        </Pressable>
        {withRecovery ? null : <Body muted>Код можно создать позже в Настройках. Пока его нет, забытый пароль не восстановить.</Body>}
        {error && <Body danger>{error}</Body>}
        <Button title="Создать" onPress={submit} busy={busy} />
        {busy && <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body>}
      </ScrollView>
    </Screen>
  );
}
