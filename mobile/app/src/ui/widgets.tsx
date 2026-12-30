import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontFamily, radius, useTheme } from './theme';
import { Button, MasterPasswordField, Tap, Txt } from './components';
import { Icon, type IconName } from './Icon';
import { showDialog, type DialogAction } from './Dialogs';
import { DialogFrame, barTop, useAnimatedValue, usePortal } from './motion';
import { TextField } from './TextField';

/** Чип канваса 2.0 (фильтр папки, набор символов): pill 38; активный — chipOn/onChipOn, иначе panel (на карточке — sunken, `onCard`). */
export function Chip({ label, active, onPress, onLongPress, accessibilityLabel, onCard }:
  { label: string; active?: boolean; onPress?: () => void; onLongPress?: () => void; accessibilityLabel?: string; onCard?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      accessibilityRole="button" accessibilityState={{ selected: !!active }} accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress} onLongPress={onLongPress}
      style={[w.chip, { backgroundColor: active ? t.chipOn : onCard ? t.sunken : t.panel }]}>
      <Txt weight="semibold" size={14} style={{ color: active ? t.onChipOn : onCard ? t.muted : t.text }}>{label}</Txt>
    </Tap>
  );
}

/** Кнопка-иконка 44×44 (зона нажатия по макету). `soft` — с круглой заливкой sunken, `accent` — мятная (главное действие строки). */
export function IconButton({ icon, label, onPress, soft = true, accent, disabled, confirm = icon === 'copy' }:
  { icon: IconName; label: string; onPress: () => void; soft?: boolean; accent?: boolean; disabled?: boolean; /** После нажатия значок ненадолго становится галочкой. */ confirm?: boolean }) {
  const t = useTheme();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const timer = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} hitSlop={4}
      disabled={disabled} onPress={() => { onPress(); if (confirm) setDone(true); }}
      style={[w.icon, accent ? { backgroundColor: t.accent } : soft ? { backgroundColor: t.sunken } : null, disabled && { opacity: 0.4 }]}>
      <Icon name={done ? 'check' : icon} color={accent ? t.onAccent : done ? t.accentText : t.text} />
    </Tap>
  );
}

/** Короткое сообщение внизу — в слое поверх всех листов и страниц; появляется и уходит плавно. */
export function Toast({ text }: { text: string | null }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState(text);
  const a = useAnimatedValue(text ? 1 : 0);
  useEffect(() => {
    if (text) { setShown(text); return undefined; }
    // После исчезновения слой убираем: следующий показ окажется поверх открытых листов.
    const timer = setTimeout(() => setShown(null), 260);
    return () => clearTimeout(timer);
  }, [text]);
  const ty = a.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
  return usePortal(shown ? (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View accessibilityLiveRegion="polite" accessibilityRole="alert"
        style={[w.toast, { bottom: barTop(insets.bottom) + 10, backgroundColor: t.toast, shadowColor: t.shadow, opacity: a, transform: [{ translateY: ty }] }]}>
        <Icon name="check" color={t.toastIcon} size={18} strokeWidth={2.4} />
        <Txt size={15} style={{ color: t.toastText, flex: 1 }}>{shown}</Txt>
      </Animated.View>
    </View>
  ) : null, false);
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

/** Подтверждение опасного действия на нижнем листе (хост — `DialogHost` в layout хранилища). */
export function confirmDialog(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  showDialog({ title, message, layout: 'buttons', actions: [
    { text: 'Отмена' },
    { text: confirmLabel, destructive: true, onPress: onConfirm },
  ] });
}

/** Меню действий на нижнем листе: пункты списком и «Отмена». Пункт `destructive` — красным. */
export function actionMenu(title: string, items: DialogAction[]) {
  showDialog({ title, layout: 'list', actions: items });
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
    <DialogFrame visible={visible} onClose={onCancel} overlay={t.scrim}>
        <View style={[w.dialog, { backgroundColor: t.sheet, borderColor: t.border }]}>
        <ScrollView showsVerticalScrollIndicator={false} style={w.dialogScroll} contentContainerStyle={w.dialogBody} keyboardShouldPersistTaps="handled" bounces={false}>
          <Txt weight="bold" size={18} accessibilityRole="header">{title}</Txt>
          {hint ? <Txt size={14} tone="muted">{hint}</Txt> : null}
          {secure ? (
            <MasterPasswordField label={label} autoFocus value={value} onChangeText={setValue}
              onSubmitEditing={() => onSubmit(value)} textContentType="password" />
          ) : (
            <TextField
              accessibilityLabel={label} autoFocus value={value} onChangeText={setValue}
              maxLength={64} onSubmitEditing={() => onSubmit(value)}
              autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
              placeholder={label} placeholderTextColor={t.muted} selectionColor={t.accentText}
              style={[w.input, { backgroundColor: t.panel, color: t.text, borderColor: t.borderField }]} />
          )}
          {error ? <Txt tone="danger">{error}</Txt> : null}
          <Button title={confirmLabel} onPress={() => onSubmit(value)} busy={busy} disabled={value.trim().length === 0} />
          <Button title="Отмена" secondary onPress={onCancel} />
        </ScrollView>
        </View>
    </DialogFrame>
  );
}

const w = StyleSheet.create({
  chip: { borderRadius: radius.pill, height: 38, paddingHorizontal: 16, justifyContent: 'center' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  toast: {
    position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12,
    shadowOpacity: 0.25, shadowRadius: 15, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  dialog: { borderRadius: radius.sheet, borderWidth: StyleSheet.hairlineWidth, flexShrink: 1, overflow: 'hidden' },
  dialogScroll: { flexGrow: 0, flexShrink: 1 },
  dialogBody: { padding: 20, gap: 12 },
  input: { borderWidth: 1, borderRadius: radius.field, paddingHorizontal: 16, height: 56, fontSize: 17, fontFamily: fontFamily.regular },
});
