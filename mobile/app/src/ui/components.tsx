import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { strengthLevel, strengthScore } from '../services/passwordStrength';

export function Screen({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  return <SafeAreaView style={[s.screen, { backgroundColor: t.bg }]}>{children}</SafeAreaView>;
}

export function Title({ children, onLongPress }: { children: string; onLongPress?: () => void }) {
  const t = useTheme();
  return <Text onLongPress={onLongPress} style={[s.title, { color: t.text }]}>{children}</Text>;
}

export function Body({ children, muted, danger }: { children: React.ReactNode; muted?: boolean; danger?: boolean }) {
  const t = useTheme();
  return <Text style={[s.body, { color: danger ? t.danger : muted ? t.muted : t.text }]}>{children}</Text>;
}

export function Field(props: TextInputProps & { label: string }) {
  const t = useTheme();
  const { label, ...rest } = props;
  return (
    <View style={s.field}>
      <Text style={[s.label, { color: t.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
        style={[s.input, { backgroundColor: t.sunken, color: t.text, borderColor: t.border }]}
        {...rest}
      />
    </View>
  );
}

export function Button({ title, onPress, disabled, busy, secondary }:
  { title: string; onPress: () => void; disabled?: boolean; busy?: boolean; secondary?: boolean }) {
  const t = useTheme();
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button" disabled={off} onPress={onPress}
      style={[s.button, { backgroundColor: secondary ? t.accentSoft : t.accent, opacity: off ? 0.5 : 1 }]}>
      {busy ? <ActivityIndicator color={secondary ? t.accent : t.onAccent} />
        : <Text style={[s.buttonText, { color: secondary ? t.accent : t.onAccent }]}>{title}</Text>}
    </Pressable>
  );
}

export function StrengthMeter({ password }: { password: string }) {
  const t = useTheme();
  const score = strengthScore(password);
  const level = strengthLevel(password);
  const color = level === 'strong' ? t.ok : level === 'medium' ? '#D97706' : t.danger;
  const label = level === 'strong' ? 'Надёжный' : level === 'medium' ? 'Средний' : level === 'weak' ? 'Слабый' : '';
  return (
    <View style={s.meter} accessibilityLabel={label ? `Надёжность пароля: ${label}` : undefined}>
      <View style={s.segments}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={[s.segment, { backgroundColor: i <= score && password ? color : t.border }]} />
        ))}
      </View>
      <Text style={[s.chip, { color }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20, paddingVertical: 16, gap: 14 },
  title: { fontSize: 30, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22 },
  field: { gap: 6 },
  label: { fontSize: 13 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17 },
  button: { borderRadius: 16, paddingVertical: 15, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segments: { flex: 1, flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  chip: { fontSize: 13, fontWeight: '600', minWidth: 72, textAlign: 'right' },
});
