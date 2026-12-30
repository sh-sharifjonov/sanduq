import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { syncController } from '../../src/sync/runtime';
import { Tap, Txt } from '../../src/ui/components';
import { Logo } from '../../src/ui/Brand';
import { Icon } from '../../src/ui/Icon';
import { PressScale } from '../../src/ui/motion';
import { NO_REMOTE_HINT, SIGN_IN_FAILED_TEXT } from '../../src/ui/syncText';
import { radius, useTheme } from '../../src/ui/theme';

const POINTS = ['Шифрование на устройстве', 'Файл хранится в вашем Google Диске', 'Телефон, компьютер и браузер'];

/** Приветствие по макету 3.0 (экран 05): экран цвета тёмной карточки палитры; вход через Google или без него. */
export default function Welcome() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const openFromDrive = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await syncController.signInAndProbe();
      if (!r.ok) setMessage(SIGN_IN_FAILED_TEXT[r.reason]);
      else if (r.hasRemote) router.push('/open-remote');
      else setMessage(NO_REMOTE_HINT);
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.hero, backgroundImage: t.heroImage }}>
      <StatusBar style="light" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content} bounces={false}>
        <View pointerEvents="none" style={[s.ring, { borderColor: t.heroDeco }]} />
        <View pointerEvents="none" style={[s.dot, { backgroundColor: t.heroDeco }]} />
        <Logo size={84} />
        <Txt size={13} weight="bold" style={[s.eyebrow, { color: t.heroMute }]}>Менеджер паролей</Txt>
        <Txt accessibilityRole="header" weight="bold" size={56} onLongPress={() => router.push('/selfcheck')}
          style={[s.title, { color: t.onHero }]}>Sanduq</Txt>
        <Txt size={18} weight="medium" style={{ color: t.onHero, lineHeight: 25 }}>Все пароли — в одном сундуке. Ключ только у вас.</Txt>
        <View style={s.points}>
          {POINTS.map((p) => (
            <View key={p} style={s.point}>
              <View style={[s.bullet, { backgroundColor: t.heroMute }]} />
              <Txt size={15} style={{ color: t.heroMute, flexShrink: 1 }}>{p}</Txt>
            </View>
          ))}
        </View>
        <View style={{ flex: 1, minHeight: 24 }} />
        {message ? <Txt size={14} weight="semibold" style={{ color: t.onHero, marginBottom: 12 }}>{message}</Txt> : null}
        <PressScale scale={0.98} accessibilityRole="button" accessibilityLabel="Войти через Google" accessibilityState={{ busy, disabled: busy }}
          disabled={busy} onPress={() => void openFromDrive()} style={[s.google, { backgroundColor: t.accent }]}>
          <Txt size={17} weight="bold" style={{ color: t.onAccent }}>Войти через Google</Txt>
          <View style={[s.arrow, { backgroundColor: t.onAccent }]}>
            {busy ? <ActivityIndicator color={t.accent} /> : <Icon name="arrow" color={t.accent} size={20} strokeWidth={2.6} />}
          </View>
        </PressScale>
        <Tap accessibilityRole="button" accessibilityLabel="Начать без Google" disabled={busy} onPress={() => router.push('/create')}
          style={[s.local, { backgroundColor: t.heroFill }]}>
          <Txt size={16} weight="bold" style={{ color: t.onHero }}>Начать без Google</Txt>
        </Tap>
        <Txt size={12} style={[s.foot, { color: t.heroMute }]}>Sanduq видит только свой файл на Диске — другие ваши файлы ему недоступны.</Txt>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 36, paddingBottom: 16, overflow: 'hidden' },
  ring: { position: 'absolute', right: -90, top: -70, width: 300, height: 300, borderRadius: 150, borderWidth: 46 },
  dot: { position: 'absolute', right: 40, top: 150, width: 70, height: 70, borderRadius: 35 },
  eyebrow: { marginTop: 22, textTransform: 'uppercase', letterSpacing: 1.5 },
  title: { marginTop: 6, lineHeight: 64, letterSpacing: -2.5 },
  points: { gap: 10, marginTop: 22 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bullet: { width: 7, height: 7, borderRadius: 4 },
  google: { height: 58, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 24, paddingRight: 8 },
  arrow: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  local: { marginTop: 10, height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  foot: { marginTop: 12, textAlign: 'center', lineHeight: 17 },
});
