import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Animated, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Tap, Body, Button, Screen, Txt } from '../../src/ui/components';
import { Icon } from '../../src/ui/Icon';
import { fontFamily, radius, useTheme } from '../../src/ui/theme';
import { useShake } from '../../src/ui/motion';
import { Logo } from '../../src/ui/Brand';
import { authErrorText } from '../../src/ui/messages';
import { PICK_VERSION } from '../../src/ui/versionsText';
import { biometric } from '../../src/services/biometricRuntime';
import { biometricOutcomeText, unlockWithBiometric } from '../../src/services/biometricFlow';
import { getSodium } from '../../src/services/sodium';
import { TextField } from '../../src/ui/TextField';

const s = StyleSheet.create({
  bio: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 20, paddingRight: 6, borderRadius: radius.pill, borderWidth: 1, gap: 6 },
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
  const [broken, setBroken] = useState(false);   // повреждён файл в Drive, а другой копии нет
  const shake = useShake(error);
  const [bioReady, setBioReady] = useState(false);
  const passwordRef = useRef<{ focus: () => void } | null>(null);

  const submit = async () => {
    setError(null);
    const r = await unlock(password);
    if (r.ok) { setPassword(''); router.replace('/vault'); return; }
    setError(authErrorText[r.error]);
    setBroken(r.error === 'corrupted' && await useVaultStore.getState().onlyInDrive());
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
      {/* С открытой клавиатурой содержимое выше экрана: прокрутка. */}
      <ScrollView contentContainerStyle={{ flexGrow: 1, gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={{ paddingTop: 40, gap: 0 }}>
        <Logo size={76} />
        <Txt weight="bold" size={30} onLongPress={() => router.push('/selfcheck')} accessibilityRole="header"
          style={{ marginTop: 22, letterSpacing: -0.6, lineHeight: 36 }}>Хранилище заблокировано</Txt>
      </View>
      <View style={{ marginTop: 28, gap: 10 }}>
        <Animated.View style={[s.row, { backgroundColor: t.panel, borderColor: t.border, transform: [{ translateX: shake }] }]}>
          <TextField
            ref={passwordRef as never} accessibilityLabel="Мастер-пароль" placeholder="Мастер-пароль" placeholderTextColor={t.muted}
            selectionColor={t.accentText} autoFocus value={password} onChangeText={setPassword}
            editable={!busy} onSubmitEditing={submit} textContentType="password"
            autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false} secureTextEntry={!shown}
            style={[s.input, { color: t.text, fontFamily: fontFamily.regular }]} />
          <Tap accessibilityRole="button" accessibilityLabel={shown ? 'Скрыть мастер-пароль' : 'Показать мастер-пароль'}
            hitSlop={4} onPress={() => setShown((v) => !v)} style={[s.eye, { backgroundColor: t.sunken }]}>
            <Icon name={shown ? 'eyeOff' : 'eye'} color={t.text} />
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel="Открыть" accessibilityState={{ disabled: busy || password.length === 0, busy }}
            disabled={busy || password.length === 0} onPress={submit}
            style={[s.go, { backgroundColor: t.accent }]}>
            <Icon name="arrow" color={t.onAccent} size={20} strokeWidth={2.4} />
          </Tap>
        </Animated.View>
        <Txt size={13} tone="muted" style={{ paddingHorizontal: 6 }}>
          Ключ вычисляется на телефоне. Мастер-пароль никуда не отправляется.
        </Txt>
        {error && <Body danger>{error}</Body>}
        {broken && <Button title={PICK_VERSION} secondary disabled={busy} onPress={() => router.push('/versions')} />}
        {busy && <Body muted>Проверка пароля…</Body>}
        <Tap accessibilityRole="button" accessibilityLabel="Забыли пароль?" disabled={busy} hitSlop={8}
          onPress={() => router.push('/recover')} style={{ alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 8 }}>
          <Txt size={15} weight="semibold" style={{ textDecorationLine: 'underline' }}>Забыли пароль?</Txt>
        </Tap>
      </View>
      <View style={{ flex: 1 }} />
      {bioReady && (
        <View style={{ alignItems: 'center', gap: 10, paddingBottom: 12 }}>
          <Tap accessibilityRole="button" accessibilityLabel={biometric.label()} disabled={busy} onPress={() => void tryBiometric()}
            style={[s.bio, { backgroundColor: t.panel }]}>
            <Icon name={Platform.OS === 'ios' ? 'face' : 'fingerprint'} color={t.text} size={34} strokeWidth={1.8} />
          </Tap>
          <Txt size={14} weight="semibold">{biometric.label()}</Txt>
        </View>
      )}
      </ScrollView>
    </Screen>
  );
}
