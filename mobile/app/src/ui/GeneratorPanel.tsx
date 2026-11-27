import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { PASSWORD_LIMITS, type PasswordOptions } from '../../../core/src/sanduq';
import { getSodium } from '../services/sodium';
import { secretClipboard, CLIPBOARD_CLEAR_MS } from '../services/clipboard';
import {
  CHAR_SET_KEYS, CHAR_SET_LABELS, entropyLevel, entropyOf, initialOptions, regenerate, setLength,
  toggleExcludeSimilar, toggleSet,
} from '../services/generatorModel';
import { Button } from './components';
import { Chip, IconButton, Toast, useToast } from './widgets';
import { useTheme } from './theme';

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
  const levelColor = level === 'strong' ? t.ok : level === 'medium' ? '#D97706' : t.danger;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityLabel="Сгенерированный пароль" selectable
          style={[s.password, { color: t.text, backgroundColor: t.sunken, borderColor: t.border }]}>{password}</Text>
        <Text testID="entropy" style={{ color: levelColor, fontWeight: '600' }}>
          Энтропия ≈ {Math.round(bits)} бит
        </Text>

        <View style={s.row}>
          <Text style={{ color: t.text, fontSize: 16, flex: 1 }}>Длина: <Text testID="length">{options.length}</Text></Text>
          <IconButton glyph="−" label="Короче" onPress={() => setOptions((o) => setLength(o, o.length - 1))} />
          <IconButton glyph="+" label="Длиннее" onPress={() => setOptions((o) => setLength(o, o.length + 1))} />
        </View>
        <Text style={{ color: t.muted, fontSize: 13 }}>
          От {PASSWORD_LIMITS.minLength} до {PASSWORD_LIMITS.maxLength} символов
        </Text>

        <View style={s.chips}>
          {CHAR_SET_KEYS.map((k) => (
            <Chip key={k} label={CHAR_SET_LABELS[k]} active={options[k]}
              accessibilityLabel={`Набор ${CHAR_SET_LABELS[k]}`}
              onPress={() => setOptions((o) => toggleSet(o, k))} />
          ))}
          <Chip label="Исключить похожие" active={options.excludeSimilar}
            onPress={() => setOptions((o) => toggleExcludeSimilar(o))} />
        </View>

        <Button title="Ещё раз" secondary onPress={() => void generate(options)} />
        <Button title="Копировать" secondary disabled={!password}
          onPress={() => { void secretClipboard.copy(password); showToast(COPIED_TEXT); }} />
        {onUse ? <Button title="Использовать" disabled={!password} onPress={() => onUse(password)} /> : null}
      </ScrollView>
      <Toast text={toast} />
    </View>
  );
}

const s = StyleSheet.create({
  content: { gap: 14, paddingBottom: 24 },
  password: { fontSize: 20, fontFamily: 'monospace', padding: 16, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
