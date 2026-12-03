import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { fontFamily, radius, useTheme } from './theme';
import { Button, MasterPasswordField, Txt } from './components';
import { Icon, type IconName } from './Icon';

/** Чип (тег-фильтр, набор символов, выбранный тег): pill; активный — accentSoft/accentText (UI.md §1), иначе panel с рамкой. */
export function Chip({ label, active, onPress, onLongPress, accessibilityLabel }:
  { label: string; active?: boolean; onPress?: () => void; onLongPress?: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ selected: !!active }} accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress} onLongPress={onLongPress}
      style={[w.chip, active ? { backgroundColor: t.accentSoft, borderColor: t.accentSoft } : { backgroundColor: t.panel, borderColor: t.border }]}>
      <Txt weight={active ? 'semibold' : 'regular'} size={13} style={{ color: active ? t.accentText : t.text }}>{label}</Txt>
    </Pressable>
  );
}

/** Кнопка-иконка 44×44 (зона нажатия по макету). `soft` — с фоном accentSoft. */
export function IconButton({ icon, label, onPress, soft = true }: { icon: IconName; label: string; onPress: () => void; soft?: boolean }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress}
      style={[w.icon, soft ? { backgroundColor: t.accentSoft } : null]}>
      <Icon name={icon} color={soft ? t.accentText : t.text} />
    </Pressable>
  );
}

export function Toast({ text }: { text: string | null }) {
  const t = useTheme();
  if (!text) return null;
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert"
      style={[w.toast, { backgroundColor: t.toast, shadowColor: t.shadow }]}>
      <Icon name="check" color={t.toastIcon} size={18} strokeWidth={2.4} />
      <Txt size={15} style={{ color: t.toastText, flex: 1 }}>{text}</Txt>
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
      <View style={[w.backdrop, { backgroundColor: t.scrim }]}>
        <View style={[w.dialog, { backgroundColor: t.sheet, borderColor: t.border }]}>
          <Txt weight="bold" size={18} accessibilityRole="header">{title}</Txt>
          {hint ? <Txt size={14} tone="muted">{hint}</Txt> : null}
          {secure ? (
            <MasterPasswordField label={label} autoFocus value={value} onChangeText={setValue}
              onSubmitEditing={() => onSubmit(value)} textContentType="password" />
          ) : (
            <TextInput
              accessibilityLabel={label} autoFocus value={value} onChangeText={setValue}
              maxLength={64} onSubmitEditing={() => onSubmit(value)}
              autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
              placeholder={label} placeholderTextColor={t.muted} selectionColor={t.accentText}
              style={[w.input, { backgroundColor: t.panel, color: t.text, borderColor: t.borderStrong }]} />
          )}
          {error ? <Txt tone="danger">{error}</Txt> : null}
          <Button title={confirmLabel} onPress={() => onSubmit(value)} busy={busy} disabled={value.trim().length === 0} />
          <Button title="Отмена" secondary onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const w = StyleSheet.create({
  chip: { borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 8, marginRight: 8 },
  icon: { width: 44, height: 44, borderRadius: radius.field, alignItems: 'center', justifyContent: 'center' },
  toast: {
    position: 'absolute', left: 16, right: 16, bottom: 96, flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 14,
    shadowOpacity: 0.25, shadowRadius: 15, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  backdrop: { flex: 1, justifyContent: 'center', padding: 24 },
  dialog: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 12 },
  input: { borderWidth: 1, borderRadius: radius.button, paddingHorizontal: 16, height: 58, fontSize: 17, fontFamily: fontFamily.regular },
});
