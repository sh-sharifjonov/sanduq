import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tap } from './components';
import { Icon } from './Icon';
import { TextField } from './TextField';
import { fontFamily, radius, useTheme } from './theme';

export const CLEAR_SEARCH = 'Очистить поле поиска';

/** Поле поиска: лупа слева, крестик справа, пока есть текст. Крестик не трогает фокус: открытая клавиатура остаётся, закрытая не появляется. */
export function SearchField({ value, onChange, placeholder, label = 'Поиск' }:
  { value: string; onChange: (v: string) => void; placeholder: string; label?: string }) {
  const t = useTheme();
  return (
    <View style={[s.search, { backgroundColor: t.panel }]}>
      <Icon name="search" color={t.muted} size={17} strokeWidth={2.2} />
      <TextField
        accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={t.muted}
        selectionColor={t.accentText} value={value} onChangeText={onChange} returnKeyType="search"
        autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
        style={[s.input, { color: t.text, fontFamily: fontFamily.regular }]} />
      {value !== '' ? (
        <Tap accessibilityRole="button" accessibilityLabel={CLEAR_SEARCH} onPress={() => onChange('')} style={s.clear}>
          <Icon name="close" color={t.muted} size={17} strokeWidth={2.2} />
        </Tap>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 16, borderRadius: radius.pill },
  input: { flex: 1, minWidth: 0, fontSize: 15, height: 44, paddingVertical: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
