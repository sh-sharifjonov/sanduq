import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { View } from 'react-native';
import { Body, Button, MasterPasswordField, Screen, Txt } from '../../src/ui/components';
import { Logo } from '../../src/ui/Brand';
import { authErrorText } from '../../src/ui/messages';
import { biometric } from '../../src/services/biometricRuntime';
import { biometricOutcomeText, unlockWithBiometric } from '../../src/services/biometricFlow';
import { getSodium } from '../../src/services/sodium';

export default function Unlock() {
  const busy = useVaultStore((s) => s.busy);
  const unlock = useVaultStore((s) => s.unlock);
  const unlockWithKey = useVaultStore((s) => s.unlockWithKey);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bioReady, setBioReady] = useState(false);
  const passwordRef = useRef<{ focus: () => void } | null>(null);

  const submit = async () => {
    setError(null);
    const r = await unlock(password);
    if (r.ok) { setPassword(''); router.replace('/vault'); } else setError(authErrorText[r.error]);
  };

  const tryBiometric = useCallback(async () => {
    setError(null);
    const outcome = await unlockWithBiometric(biometric, unlockWithKey, getSodium);
    if (outcome === 'ok') { setPassword(''); router.replace('/vault'); return; }
    if (outcome === 'canceled') return;
    setError(biometricOutcomeText[outcome] ?? null);
    setBioReady(await biometric.isEnabled());   // при сбросе кнопка пропадает
  }, [unlockWithKey]);

  // Если биометрия включена и не просрочена — системный диалог сразу (UI.md); «Ввести мастер-пароль» остаётся под ним.
  useEffect(() => {
    let alive = true;
    void biometric.isEnabled().then((on) => {
      if (!alive) return;
      setBioReady(on);
      if (on) void tryBiometric();
    });
    return () => { alive = false; };
  }, [tryBiometric]);

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 56, paddingBottom: 16 }}>
        <Logo size={80} />
        <Txt weight="bold" size={26} onLongPress={() => router.push('/selfcheck')} accessibilityRole="header">С возвращением</Txt>
        <Txt tone="muted">Хранилище заблокировано</Txt>
      </View>
      <MasterPasswordField label="Мастер-пароль" autoFocus value={password} onChangeText={setPassword}
        editable={!busy} onSubmitEditing={submit} textContentType="password" inputRef={passwordRef} />
      {error && <Body danger>{error}</Body>}
      <Button title="Открыть" icon="lock" onPress={submit} busy={busy} disabled={password.length === 0} />
      {bioReady && (
        <Button title="Ввести мастер-пароль" secondary disabled={busy}
          onPress={() => { passwordRef.current?.focus(); }} />
      )}
      {busy && <Body muted>Проверка пароля…</Body>}
    </Screen>
  );
}
