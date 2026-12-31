// Экран «Аварийный набор» (ADR 0008 §2, решение 11): код показывается один раз, без «копировать»; подтверждение —
// ввести последнюю группу. Защита от скриншотов — общий screenGuard (Android FLAG_SECURE на весь процесс; iOS — только заглушка).
import React, { useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useKit } from '../store/kitStore';
import { KIT_LINES, KIT_TITLE, codeGroups, lastGroupMatches } from '../services/emergencyKit';
import { Body, Button, Field, Group, Row, Screen, ScreenHeader, SectionLabel, Txt, useScrollPad } from './components';
import { type IconName } from './Icon';
import { monoFamily, radius, useTheme } from './theme';

// Иконки строк пояснения по порядку KIT_LINES: записать от руки, второй мастер-пароль, что делать при забытом пароле.
const KIT_ICONS: IconName[] = ['edit', 'lock', 'key'];

export function EmergencyKit() {
  const t = useTheme();
  const code = useKit((s) => s.code);
  const [typed, setTyped] = useState('');
  const scrollPad = useScrollPad();
  // Выйти без подтверждения нельзя: код уже записан в слот, а на экране его видно только сейчас.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();   // код затирается в done() и при блокировке (runtime.onLock)
  }, []);
  if (!code) return <Screen><Body muted>Код уже показан. Новый можно выпустить в Настройках.</Body><Button title="Закрыть" onPress={() => router.back()} /></Screen>;

  const done = () => {
    const then = useKit.getState().then;
    useKit.getState().clear();
    if (then === 'back') router.back(); else router.replace('/vault');
  };

  return (
    <Screen bleed>
      <ScreenHeader title={KIT_TITLE} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: scrollPad }} keyboardShouldPersistTaps="handled">
        <Txt size={14} tone="muted">Код восстановления. Показываем один раз — перепишите от руки.</Txt>
        <View style={[s.code, { backgroundColor: t.hero, backgroundImage: t.heroImage }]}>
          <Txt size={13} style={{ color: t.heroMute }}>Код восстановления</Txt>
          <View accessibilityLabel={`Код восстановления: ${codeGroups(code).join(', ')}`} style={{ gap: 6 }}>
            {codeGroups(code).map((g, i) => (
              <View key={i} style={s.codeRow}>
                <Txt size={12} style={{ color: t.heroMute, width: 16 }}>{String(i + 1)}</Txt>
                <Txt testID={`kit-group-${i}`} weight="bold" size={26} style={{ color: t.onHero, fontFamily: monoFamily, letterSpacing: 3 }}>{g}</Txt>
              </View>
            ))}
          </View>
        </View>
        <Group>{KIT_LINES.map((l, i) => <Row key={l} icon={KIT_ICONS[i]} title={l} />)}</Group>
        <SectionLabel>Проверка</SectionLabel>
        <Group>
          <Field bare label="Последняя группа кода (5 символов)" value={typed} onChangeText={setTyped} autoCapitalize="characters" maxLength={9}
            style={{ fontFamily: monoFamily, letterSpacing: 3 }} />
        </Group>
        <Button title="Я записал код" disabled={!lastGroupMatches(code, typed)} onPress={done} />
        <Txt size={12} tone="muted" style={{ textAlign: 'center' }}>Выйти без подтверждения нельзя: код уже в файле.</Txt>
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  code: { borderRadius: radius.card, padding: 18, gap: 12 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
