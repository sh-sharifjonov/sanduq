// Экран «Аварийный набор» (ADR 0008 §2, решение 11): код показывается один раз, без «копировать»; подтверждение —
// ввести последнюю группу. Защита от скриншотов — общий screenGuard (Android FLAG_SECURE на весь процесс; iOS — только заглушка).
import React, { useEffect, useState } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useKit } from '../store/kitStore';
import { KIT_LINES, KIT_TITLE, codeGroups, lastGroupMatches } from '../services/emergencyKit';
import { Body, Button, Card, Field, Screen, Title, Txt } from './components';
import { monoFamily } from './theme';

export function EmergencyKit() {
  const code = useKit((s) => s.code);
  const [typed, setTyped] = useState('');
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
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
        <Title>{KIT_TITLE}</Title>
        <Card style={{ padding: 18, gap: 8, alignItems: 'center' }}>
          <Txt size={13} tone="muted">Код восстановления</Txt>
          <View accessibilityLabel={`Код восстановления: ${codeGroups(code).join(', ')}`} style={{ alignItems: 'center', gap: 6 }}>
            {codeGroups(code).map((g, i) => (
              <Txt key={i} testID={`kit-group-${i}`} weight="bold" size={26} style={{ fontFamily: monoFamily, letterSpacing: 3 }}>{g}</Txt>
            ))}
          </View>
        </Card>
        {KIT_LINES.map((l) => <Body key={l} muted>{l}</Body>)}
        <Field label="Последняя группа кода (5 символов)" value={typed} onChangeText={setTyped} autoCapitalize="characters" maxLength={9} />
        <Button title="Я записал код" disabled={!lastGroupMatches(code, typed)} onPress={done} />
      </ScrollView>
    </Screen>
  );
}
