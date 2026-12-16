import React, { useState } from 'react';
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AVATAR_TINT, avatarColor, fontFamily, initialOf, radius, useTheme, type FontWeight, type Theme } from './theme';
import { Icon, type IconName } from './Icon';
import { strengthLevel, strengthScore } from '../services/passwordStrength';

/**
 * Нажимаемая область по дизайну 3.0: состояние нажатия (затемнение + лёгкое сжатие), кольцо фокуса для клавиатуры/TalkBack,
 * неактивное состояние. Все кнопки, строки и чипы строятся на ней, а не на системных контролах.
 */
export function Tap({ style, disabled, onFocus, onBlur, children, ...rest }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...rest} disabled={disabled}
      onFocus={(e) => { setFocused(true); onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      style={({ pressed }) => [
        style,
        pressed && { opacity: 0.7, transform: [{ scale: 0.97 }] },
        focused && { outlineWidth: 2, outlineColor: t.accentText, outlineOffset: 2 },
        disabled && { opacity: 0.45 },
      ]}>
      {children}
    </Pressable>
  );
}

/** Переключатель по дизайну (дорожка 50×30, бегунок 24); вместо системного Switch. Метка/состояние — для скринридера. */
export function Toggle({ value, onValueChange, disabled, accessibilityLabel, testID }:
  { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean; accessibilityLabel?: string; testID?: string }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="switch" accessibilityState={{ checked: value, disabled: !!disabled }} accessibilityLabel={accessibilityLabel}
      testID={testID} disabled={disabled} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }} onPress={() => onValueChange(!value)}
      style={[s.track, { backgroundColor: value ? t.swOn : t.swOff, justifyContent: value ? 'flex-end' : 'flex-start' }]}>
      <View style={[s.knob, { backgroundColor: value ? t.knobOn : t.knobOff }]} />
    </Tap>
  );
}

export function Screen({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  return <SafeAreaView style={[s.screen, { backgroundColor: t.bg }]}>{children}</SafeAreaView>;
}

type Tone = 'text' | 'muted' | 'accent' | 'danger' | 'ok' | 'warn';
const toneColor = (t: Theme, tone: Tone): string =>
  ({ text: t.text, muted: t.muted, accent: t.accentText, danger: t.danger, ok: t.ok, warn: t.warn })[tone];

/** Текст темы: семейство Inter по весу, цвет по тону. */
export function Txt({ weight = 'regular', size = 15, tone = 'text', style, ...rest }:
  TextProps & { weight?: FontWeight; size?: number; tone?: Tone }) {
  const t = useTheme();
  return <Text {...rest} style={[{ fontFamily: fontFamily[weight], fontSize: size, color: toneColor(t, tone) }, style]} />;
}

export function Title({ children, onLongPress }: { children: string; onLongPress?: () => void }) {
  return <Txt accessibilityRole="header" weight="bold" size={28} onLongPress={onLongPress} style={s.title}>{children}</Txt>;
}

export function Body({ children, muted, danger }: { children: React.ReactNode; muted?: boolean; danger?: boolean }) {
  return <Txt size={16} tone={danger ? 'danger' : muted ? 'muted' : 'text'} style={s.body}>{children}</Txt>;
}

/** Карточка-панель канваса 2.0: panel без рамки, радиус 14. */
export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[s.card, { backgroundColor: t.panel }, style]}>{children}</View>;
}

/** Плитка-аватар: первая буква названия на стабильном цвете. */
export function Avatar({ title, size = 38 }: { title: string; size?: number }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: Math.round(size / 2), alignItems: 'center', justifyContent: 'center', backgroundColor: avatarColor(title) + AVATAR_TINT }}>
      <Text style={{ color: avatarColor(title), fontFamily: fontFamily.bold, fontSize: Math.round(size * 0.42) }}>{initialOf(title)}</Text>
    </View>
  );
}

/** Подпись-«группа» (буква списка, секция). */
export function SectionLabel({ children }: { children: string }) {
  return <Txt weight="semibold" size={13} tone="muted" style={s.sectionLabel}>{children}</Txt>;
}

/** Поле формы. `bare` — без рамки и фона, для строк внутри Card (канвас 2.0: подпись 12 muted над значением). */
export function Field(props: TextInputProps & { label: string; bare?: boolean }) {
  const t = useTheme();
  const { label, style, bare, ...rest } = props;
  return (
    <View style={bare ? s.fieldBare : s.field}>
      <Txt size={bare ? 12 : 13} tone="muted">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        selectionColor={t.accentText}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
        style={[bare ? s.inputBare : s.input, { color: t.text, fontFamily: fontFamily.regular }, !bare && { backgroundColor: t.panel, borderColor: t.borderField }, style]}
        {...rest}
      />
    </View>
  );
}

/** Поле мастер-пароля: ключ слева, «глаз» справа; по умолчанию скрыто. Основное действие экрана разблокировки. */
export function MasterPasswordField(props: TextInputProps & { label: string; inputRef?: React.Ref<{ focus: () => void }> }) {
  const t = useTheme();
  const { label, style, secureTextEntry: _ignored, inputRef, ...rest } = props;
  const [shown, setShown] = useState(false);
  return (
    <View style={[s.masterWrap, { backgroundColor: t.panel, borderColor: t.borderField }]}>
      <Icon name="key" color={t.muted} />
      <TextInput
        ref={inputRef as never}
        accessibilityLabel={label}
        placeholder={label} placeholderTextColor={t.muted} selectionColor={t.accentText}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
        secureTextEntry={!shown}
        style={[s.masterInput, { color: t.text, fontFamily: fontFamily.regular }, style]}
        {...rest}
      />
      <Tap accessibilityRole="button" accessibilityLabel={shown ? 'Скрыть мастер-пароль' : 'Показать мастер-пароль'}
        hitSlop={8} onPress={() => setShown((v) => !v)} style={s.masterEye}>
        <Icon name={shown ? 'eyeOff' : 'eye'} color={t.text} />
      </Tap>
    </View>
  );
}

export function Button({ title, onPress, disabled, busy, secondary, compact, icon }:
  { title: string; onPress: () => void; disabled?: boolean; busy?: boolean; secondary?: boolean; compact?: boolean; icon?: IconName }) {
  const t = useTheme();
  const off = disabled || busy;
  const fg = secondary ? t.text : t.onAccent;
  return (
    <Tap
      accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={[s.button, compact && s.buttonCompact, { backgroundColor: secondary ? t.sunken : t.accent }]}>
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Icon name={icon} color={fg} size={20} strokeWidth={2.2} /> : null}
          <Text style={[s.buttonText, { color: fg }]}>{title}</Text>
        </>
      )}
    </Tap>
  );
}

export function StrengthMeter({ password }: { password: string }) {
  const t = useTheme();
  const score = strengthScore(password);
  const level = strengthLevel(password);
  const color = level === 'strong' ? t.ok : level === 'medium' ? t.warn : t.danger;
  const label = level === 'strong' ? 'Надёжный' : level === 'medium' ? 'Средний' : level === 'weak' ? 'Слабый' : '';
  return (
    <View style={s.meter} accessibilityLabel={label ? `Надёжность пароля: ${label}` : undefined}>
      <View style={s.segments}>
        {[1, 2, 3, 4].map((i) => (
          <View key={i} style={[s.segment, { backgroundColor: i <= score && password ? color : t.border }]} />
        ))}
      </View>
      <Text style={[s.chip, { color, fontFamily: fontFamily.semibold }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 18, paddingVertical: 14, gap: 14 },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3, flexDirection: 'row' },
  knob: { width: 24, height: 24, borderRadius: 12 },
  title: { letterSpacing: -0.4 },
  body: { lineHeight: 22 },
  card: { borderRadius: radius.card },
  sectionLabel: { paddingTop: 12, paddingHorizontal: 6 },
  field: { gap: 6 },
  fieldBare: { gap: 3, paddingHorizontal: 14, paddingVertical: 11 },
  inputBare: { fontSize: 15, padding: 0 },
  input: { borderWidth: 1, minHeight: 48, borderRadius: radius.field, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  masterWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 58, paddingLeft: 16, paddingRight: 6, borderRadius: radius.button, borderWidth: 1 },
  masterInput: { flex: 1, fontSize: 17, paddingVertical: 0 },
  masterEye: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  button: { borderRadius: radius.button, minHeight: 56, paddingHorizontal: 18, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  buttonCompact: { minHeight: 44, borderRadius: 22 },
  buttonText: { fontSize: 16, fontFamily: fontFamily.bold },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segments: { flex: 1, flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 5, borderRadius: 3 },
  chip: { fontSize: 13, minWidth: 72, textAlign: 'right' },
});
