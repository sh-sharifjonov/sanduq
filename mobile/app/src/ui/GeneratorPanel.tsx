import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { PASSWORD_LIMITS, type PasswordOptions } from '../../../core/src/sanduq';
import { getSodium } from '../services/sodium';
import { secretClipboard, CLIPBOARD_CLEAR_MS } from '../services/clipboard';
import {
  CHAR_SET_KEYS, CHAR_SET_LABELS, entropyLevel, entropyOf, initialOptions, regenerate, setLength,
  toggleExcludeSimilar, toggleSet,
} from '../services/generatorModel';
import { Button, Card, Txt } from './components';
import { Chip, IconButton, Toast, useToast } from './widgets';
import { fontFamily, monoFamily, useTheme } from './theme';

export const COPIED_TEXT = `Пароль скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/** Генератор: вкладка (без onUse) и bottom sheet из редактора (с onUse). История не хранится. */
export function GeneratorPanel({ onUse }: { onUse?: (password: string) => void }) {
  const t = useTheme();
  const [options, setOptions] = useState<PasswordOptions>(initialOptions);
  const [password, setPassword] = useState('');
  const [toast, showToast] = useToast();

  const generate = useCallback(async (o: PasswordOptions) => {
    setPassword(regenerate(await getSodium(), o));
  }, []);
  useEffect(() => { void generate(options); }, [options, generate]);   // новые параметры → новый пароль

  const bits = entropyOf(options);
  const level = entropyLevel(bits);
  const levelColor = level === 'strong' ? t.ok : level === 'medium' ? t.warn : t.danger;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Card style={s.passwordCard}>
          <Text accessibilityLabel="Сгенерированный пароль" selectable style={[s.password, { color: t.text }]}>{password}</Text>
          <IconButton icon="refresh" label="Сгенерировать заново" onPress={() => void generate(options)} />
        </Card>
        <Text testID="entropy" style={{ color: levelColor, fontFamily: fontFamily.semibold }}>
          Энтропия ≈ {Math.round(bits)} бит
        </Text>

        <View style={s.row}>
          <Txt size={16} style={{ flex: 1 }}>Длина: <Text testID="length">{options.length}</Text></Txt>
          <IconButton icon="minus" label="Короче" onPress={() => setOptions((o) => setLength(o, o.length - 1))} />
          <IconButton icon="plus" label="Длиннее" onPress={() => setOptions((o) => setLength(o, o.length + 1))} />
        </View>
        <Txt size={13} tone="muted">
          От {PASSWORD_LIMITS.minLength} до {PASSWORD_LIMITS.maxLength} символов
        </Txt>

        <View style={s.chips}>
          {CHAR_SET_KEYS.map((k) => (
            <Chip key={k} label={CHAR_SET_LABELS[k]} active={options[k]}
              accessibilityLabel={`Набор ${CHAR_SET_LABELS[k]}`}
              onPress={() => setOptions((o) => toggleSet(o, k))} />
          ))}
          <Chip label="Исключить похожие" active={options.excludeSimilar}
            onPress={() => setOptions((o) => toggleExcludeSimilar(o))} />
        </View>

        <Button title="Копировать" icon="copy" secondary disabled={!password}
          onPress={() => { void secretClipboard.copy(password); showToast(COPIED_TEXT); }} />
        {onUse ? <Button title="Использовать" disabled={!password} onPress={() => onUse(password)} /> : null}
      </ScrollView>
      <Toast text={toast} />
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, paddingBottom: 110 },
  passwordCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, paddingLeft: 16, minHeight: 72 },
  password: { flex: 1, fontSize: 19, fontFamily: monoFamily, letterSpacing: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
