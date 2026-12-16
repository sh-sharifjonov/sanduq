import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { StyleSheet, TextInput, View } from 'react-native';
import { Tap, Body, Screen, Txt } from '../../src/ui/components';
import { Icon } from '../../src/ui/Icon';
import { fontFamily, radius, useTheme } from '../../src/ui/theme';
import { Logo } from '../../src/ui/Brand';
import { authErrorText } from '../../src/ui/messages';
import { biometric } from '../../src/services/biometricRuntime';
import { biometricOutcomeText, unlockWithBiometric } from '../../src/services/biometricFlow';
import { getSodium } from '../../src/services/sodium';

const s = StyleSheet.create({
  bio: { width: 88, height: 88, borderRadius: radius.bio, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', height: 58, paddingLeft: 20, paddingRight: 7, borderRadius: radius.pill, borderWidth: 1, marginTop: 12 },
  input: { flex: 1, fontSize: 16, paddingVertical: 0 },
  eye: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  go: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});

export default function Unlock() {
  const t = useTheme();
  const [shown, setShown] = useState(false);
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
      <View style={{ alignItems: 'center', gap: 6, paddingTop: 56 }}>
        <Logo size={96} />
        <Txt weight="bold" size={26} onLongPress={() => router.push('/selfcheck')} accessibilityRole="header" style={{ marginTop: 18, letterSpacing: -0.52 }}>Sanduq</Txt>
        <Txt tone="muted">Хранилище заблокировано</Txt>
      </View>
      <View style={{ flex: 1 }} />
      {bioReady && (
        <View style={{ alignItems: 'center', gap: 14 }}>
          <Tap accessibilityRole="button" accessibilityLabel={biometric.label()} disabled={busy} onPress={() => void tryBiometric()}
            style={[s.bio, { backgroundColor: t.panel }]}>
            <Icon name="face" color={t.accent} size={46} strokeWidth={1.6} />
          </Tap>
          <Txt size={14} tone="muted">{biometric.label()}</Txt>
        </View>
      )}
      {error && <Body danger>{error}</Body>}
      {busy && <Body muted>Проверка пароля…</Body>}
      <View style={[s.row, { backgroundColor: t.panel, borderColor: t.border }]}>
        <TextInput
          ref={passwordRef as never} accessibilityLabel="Мастер-пароль" placeholder="Мастер-пароль" placeholderTextColor={t.muted}
          selectionColor={t.accentText} autoFocus value={password} onChangeText={setPassword}
          editable={!busy} onSubmitEditing={submit} textContentType="password"
          autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false} secureTextEntry={!shown}
          style={[s.input, { color: t.text, fontFamily: fontFamily.regular }]} />
        <Tap accessibilityRole="button" accessibilityLabel={shown ? 'Скрыть мастер-пароль' : 'Показать мастер-пароль'}
          hitSlop={4} onPress={() => setShown((v) => !v)} style={s.eye}>
          <Icon name={shown ? 'eyeOff' : 'eye'} color={t.muted} />
        </Tap>
        <Tap accessibilityRole="button" accessibilityLabel="Открыть" accessibilityState={{ disabled: busy || password.length === 0, busy }}
          disabled={busy || password.length === 0} onPress={submit}
          style={[s.go, { backgroundColor: t.accent }]}>
          <Icon name="arrow" color={t.onAccent} size={20} strokeWidth={2.4} />
        </Tap>
      </View>
      <Tap accessibilityRole="button" accessibilityLabel="Забыли пароль?" disabled={busy} hitSlop={8}
        onPress={() => router.push('/recover')} style={{ alignItems: 'center', paddingVertical: 12 }}>
        <Txt size={15} tone="accent">Забыли пароль?</Txt>
      </Tap>
    </Screen>
  );
}
