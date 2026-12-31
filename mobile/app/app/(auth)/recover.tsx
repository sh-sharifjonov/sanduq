// «Забыли пароль?» (ADR 0008 §2, решение 4): код восстановления → обязательный новый пароль → ротация с НОВЫМ кодом.
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { useKit } from '../../src/store/kitStore';
import { Body, Button, Field, Group, MasterPasswordField, Screen, ScreenHeader, StrengthMeter, useScrollPad } from '../../src/ui/components';
import { authErrorText } from '../../src/ui/messages';
import { PurgeSwitch } from '../../src/ui/RecoverySettings';
import { MIN_MASTER_PASSWORD_LENGTH, MIN_PASSWORD_HINT } from '../../src/services/passwordStrength';
import { monoFamily } from '../../src/ui/theme';

export default function Recover() {
  const busy = useVaultStore((s) => s.busy);
  const recoverWithCode = useVaultStore((s) => s.recoverWithCode);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const scrollPad = useScrollPad();
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [purge, setPurge] = useState(true);
  const [drive, setDrive] = useState(false);
  useEffect(() => { void useVaultStore.getState().driveLinked().then(setDrive, () => undefined); }, []);

  const submit = async () => {
    setError(null);
    const r = await recoverWithCode(code, password, confirm, purge);
    setCode(''); setPassword(''); setConfirm('');
    if (!r.ok) { setError(authErrorText[r.error]); return; }
    useKit.getState().show(r.recoveryCode!, 'vault');   // после восстановления код всегда новый
    router.replace('/vault/kit');
  };

  return (
    <Screen bleed>
      <ScreenHeader title="Восстановление доступа" onBack={() => { if (!busy) router.back(); }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: scrollPad }} keyboardShouldPersistTaps="handled">
        <Body muted>Введите код восстановления из аварийного набора и задайте новый мастер-пароль. Прежний код перестанет работать — выпустим новый.</Body>
        <Group>
          <Field bare label="Код восстановления" value={code} onChangeText={setCode} autoCapitalize="characters" editable={!busy}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" style={{ fontFamily: monoFamily }} />
        </Group>
        <MasterPasswordField label={`Новый мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`}
          placeholder="Новый мастер-пароль" value={password} onChangeText={setPassword} editable={!busy} textContentType="newPassword" />
        <StrengthMeter password={password} hint={MIN_PASSWORD_HINT} />
        <MasterPasswordField label="Повторите новый пароль" value={confirm} onChangeText={setConfirm}
          editable={!busy} onSubmitEditing={submit} textContentType="newPassword" />
        {drive && <Group><View style={{ padding: 14 }}><PurgeSwitch value={purge} onChange={setPurge} disabled={busy} /></View></Group>}
        {error && <Body danger>{error}</Body>}
        <Button title="Восстановить" onPress={submit} busy={busy} disabled={code.trim().length === 0 || password.length === 0} />
        {busy && <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body>}
      </ScrollView>
    </Screen>
  );
}
