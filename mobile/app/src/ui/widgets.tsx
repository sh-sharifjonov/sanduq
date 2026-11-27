import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from './theme';
import { Button } from './components';

/** Чип (тег-фильтр, набор символов, выбранный тег). */
export function Chip({ label, active, onPress, accessibilityLabel }:
  { label: string; active?: boolean; onPress?: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ selected: !!active }} accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={[w.chip, { backgroundColor: active ? t.accent : t.accentSoft }]}>
      <Text style={{ color: active ? t.onAccent : t.accent, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Маленькая кнопка-иконка (текстовый глиф). */
export function IconButton({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress}
      style={[w.icon, { backgroundColor: t.accentSoft }]}>
      <Text style={{ color: t.accent, fontSize: 18, fontWeight: '600' }}>{glyph}</Text>
    </Pressable>
  );
}

export function Toast({ text }: { text: string | null }) {
  const t = useTheme();
  if (!text) return null;
  return (
    <View accessibilityLiveRegion="polite" style={[w.toast, { backgroundColor: t.text }]}>
      <Text style={{ color: t.bg, fontSize: 15 }}>{text}</Text>
    </View>
  );
}

export function useToast(durationMs = 3000): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const show = useCallback((msg: string) => {
    if (timer.current) clearTimeout(timer.current);
    setText(msg);
    timer.current = setTimeout(() => setText(null), durationMs);
  }, [durationMs]);
  return [text, show];
}

export function confirmDialog(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Отмена', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

/** Модальный запрос одной строки (новая папка, переименование; с `secure` — пароль). */
export function PromptModal({ visible, title, initial = '', confirmLabel, error, label = 'Название папки', secure, busy,
  hint, onSubmit, onCancel }:
  { visible: boolean; title: string; initial?: string; confirmLabel: string; error?: string | null;
    label?: string; secure?: boolean; busy?: boolean; hint?: string;
    onSubmit: (value: string) => void; onCancel: () => void }) {
  const t = useTheme();
  const [value, setValue] = useState(initial);
  useEffect(() => { if (visible) setValue(initial); }, [visible, initial]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={w.backdrop}>
        <View style={[w.dialog, { backgroundColor: t.panel }]}>
          <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>{title}</Text>
          {hint ? <Text style={{ color: t.muted, fontSize: 14 }}>{hint}</Text> : null}
          <TextInput
            accessibilityLabel={label} autoFocus value={value} onChangeText={setValue}
            maxLength={secure ? undefined : 64} onSubmitEditing={() => onSubmit(value)}
            secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            textContentType={secure ? 'password' : undefined}
            style={[w.input, { backgroundColor: t.sunken, color: t.text, borderColor: t.border }]} />
          {error ? <Text style={{ color: t.danger }}>{error}</Text> : null}
          <Button title={confirmLabel} onPress={() => onSubmit(value)} busy={busy} disabled={value.trim().length === 0} />
          <Button title="Отмена" secondary onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const w = StyleSheet.create({
  chip: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 20, right: 20, bottom: 96, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  dialog: { borderRadius: 20, padding: 20, gap: 12 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17 },
});
