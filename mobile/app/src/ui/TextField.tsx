// Поле ввода со своим меню правки вместо системного (как в вебе): долгое нажатие → лист «Вырезать / Копировать / Вставить /
// Выделить всё». Системное меню скрыто (contextMenuHidden). Скрытый пароль не копируется отсюда — только кнопкой приложения;
// показанный «глазом» — копируется, поэтому всё идёт через защищённый буфер (метка «секрет», очистка через 30 с).
import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ExpoClipboard from 'expo-clipboard';
import { secretClipboard } from '../services/clipboard';
import { SheetFrame } from './motion';
import { fontFamily, radius, useTheme } from './theme';

export const LONG_PRESS_MS = 500;
type Command = 'cut' | 'copy' | 'paste' | 'selectAll';
const LABELS: Record<Command, string> = { cut: 'Вырезать', copy: 'Копировать', paste: 'Вставить', selectAll: 'Выделить всё' };

type Instance = React.ComponentRef<typeof TextInput>;

export const TextField = forwardRef<Instance, TextInputProps>(function TextField(props, outer) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const input = useRef<Instance>(null);
  useImperativeHandle(outer, () => input.current as Instance);
  const sel = useRef({ start: 0, end: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState<boolean | null>(null);   // null — меню ещё не открывали: лист не создаём (полей в форме много)
  const value = props.value ?? '';
  const editable = props.editable !== false;
  const secret = props.secureTextEntry === true;

  const stop = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const replace = (text: string) => {
    const { start, end } = sel.current;
    let ins = props.multiline ? text : text.replace(/[\r\n]+/g, '');
    if (props.maxLength !== undefined) ins = ins.slice(0, Math.max(0, props.maxLength - (value.length - (end - start))));
    props.onChangeText?.(value.slice(0, start) + ins + value.slice(end));
    sel.current = { start: start + ins.length, end: start + ins.length };
  };
  const run = async (cmd: Command) => {
    setOpen(false);
    const { start, end } = sel.current;
    if (cmd === 'selectAll') { input.current?.focus(); input.current?.setSelection?.(0, value.length); return; }
    if (cmd === 'paste') { replace(await ExpoClipboard.getStringAsync()); return; }
    await secretClipboard.copy(value.slice(start, end));
    if (cmd === 'cut') replace('');
  };
  const hasSel = sel.current.end > sel.current.start;
  const items: { cmd: Command; disabled: boolean }[] = [
    ...(secret ? [] : [{ cmd: 'cut' as const, disabled: !editable || !hasSel }, { cmd: 'copy' as const, disabled: !hasSel }]),
    { cmd: 'paste', disabled: !editable },
    { cmd: 'selectAll', disabled: value === '' },
  ];

  return (
    <>
      <TextInput
        {...props}
        ref={input}
        contextMenuHidden
        accessibilityActions={[...(props.accessibilityActions ?? []), { name: 'editMenu', label: 'Правка' }]}
        onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'editMenu') setOpen(true); else props.onAccessibilityAction?.(e); }}
        onSelectionChange={(e) => { sel.current = e.nativeEvent.selection; props.onSelectionChange?.(e); }}
        onPressIn={(e) => { stop(); timer.current = setTimeout(() => { timer.current = null; setOpen(true); }, LONG_PRESS_MS); props.onPressIn?.(e); }}
        onPressOut={(e) => { stop(); props.onPressOut?.(e); }}
      />
      {open === null ? null : <SheetFrame visible={open} onClose={() => setOpen(false)} overlay={t.scrim}>
        <View style={[s.sheet, { backgroundColor: t.sheet, paddingBottom: insets.bottom + 18 }]}>
          <View style={[s.handle, { backgroundColor: t.handle }]} />
          <Text accessibilityRole="header" style={[s.title, { color: t.muted, fontFamily: fontFamily.bold }]}>Правка</Text>
          <View style={[s.group, { backgroundColor: t.sunken }]}>
            {items.map(({ cmd, disabled }, i) => (
              <Pressable key={cmd} accessibilityRole="button" accessibilityLabel={LABELS[cmd]} accessibilityState={{ disabled }}
                disabled={disabled} onPress={() => void run(cmd).catch(() => undefined)}
                style={({ pressed }) => [s.item, i > 0 && { borderTopWidth: 1, borderTopColor: t.line }, (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 }]}>
                <Text style={[s.itemText, { color: t.text, fontFamily: fontFamily.semibold }]}>{LABELS[cmd]}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </SheetFrame>}
    </>
  );
});

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 8, paddingHorizontal: 18, gap: 12 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  title: { fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 4 },
  group: { borderRadius: radius.card, overflow: 'hidden' },
  item: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 18 },
  itemText: { fontSize: 16 },
});
