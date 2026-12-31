import React, { useState } from 'react';
import {
  ActivityIndicator, Animated, Image, Pressable, StyleSheet, Text, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { AVATAR_TINT, SITE_ICON_BG, avatarColor, fontFamily, initialOf, radius, useTheme, type FontWeight, type Theme } from './theme';
import { Icon, type IconName } from './Icon';
import { levelOfScore, scoreOfBits, strengthLevel, strengthScore } from '../services/passwordStrength';
import { TextField } from './TextField';
import { useAnimatedValue, useKeyboardHeight } from './motion';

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
  const x = useAnimatedValue(value ? 20 : 0);
  return (
    <Tap accessibilityRole="switch" accessibilityState={{ checked: value, disabled: !!disabled }} accessibilityLabel={accessibilityLabel}
      testID={testID} disabled={disabled} hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }} onPress={() => onValueChange(!value)}
      style={[s.track, { backgroundColor: value ? t.swOn : t.swOff }]}>
      <Animated.View style={[s.knob, { backgroundColor: value ? t.knobOn : t.knobOff, transform: [{ translateX: x }] }]} />
    </Tap>
  );
}

/** Экран: фон темы и поля; содержимое поднимается над клавиатурой, чтобы нижние поля форм оставались видны. */
export function Screen({ children, bleed }: { children: React.ReactNode;
  /** Прокрутка доходит до нижнего края экрана (без полосы фона под ней); её содержимому нужен отступ `useScrollPad`. */
  bleed?: boolean }) {
  const t = useTheme();
  const kb = useKeyboardHeight();
  return (
    <SafeAreaView edges={bleed ? BLEED_EDGES : undefined}
      style={[s.screen, { backgroundColor: t.bg, backgroundImage: t.bgImage }, bleed && { paddingBottom: 0 }, kb > 0 && { paddingBottom: kb + 14 }]}>{children}</SafeAreaView>
  );
}
const BLEED_EDGES: Edge[] = ['top', 'left', 'right'];

/** Нижний отступ прокрутки на экране с `bleed`; `extra` — место под нижнюю панель. */
export const useScrollPad = (extra = 14): number => useSafeAreaInsets().bottom + extra;

type Tone = 'text' | 'muted' | 'accent' | 'danger' | 'ok' | 'warn';
const toneColor = (t: Theme, tone: Tone): string =>
  ({ text: t.text, muted: t.muted, accent: t.accentText, danger: t.danger, ok: t.ok, warn: t.warn })[tone];

/** Текст темы: семейство Onest по весу, цвет по тону. */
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

/** Плитка-аватар: иконка сайта из хранилища (ADR 0010, проверена ядром), без неё — первая буква названия на стабильном цвете. */
export function Avatar({ title, icon, size = 38 }: { title: string; icon?: string; size?: number }) {
  if (icon) {
    const side = Math.round(size * 0.62);
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: size, height: size, borderRadius: Math.round(size / 2), alignItems: 'center', justifyContent: 'center', backgroundColor: SITE_ICON_BG }}>
        <Image testID="site-icon" source={{ uri: `data:image/png;base64,${icon}` }} resizeMode="contain" style={{ width: side, height: side }} />
      </View>
    );
  }
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: Math.round(size / 2), alignItems: 'center', justifyContent: 'center', backgroundColor: avatarColor(title) + AVATAR_TINT }}>
      <Text style={{ color: avatarColor(title), fontFamily: fontFamily.bold, fontSize: Math.round(size * 0.42) }}>{initialOf(title)}</Text>
    </View>
  );
}

/** Подпись-«группа» (буква списка, секция). */
export function SectionLabel({ children }: { children: string }) {
  return <Txt weight="bold" size={13} tone="muted" style={s.sectionLabel}>{children}</Txt>;
}

/** Круглая кнопка 44×44 шапки (назад, закрыть, замок) на карточном фоне. */
export function RoundButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} hitSlop={4} disabled={disabled} onPress={onPress}
      style={[s.round, { backgroundColor: t.panel }]}>
      <Icon name={icon} color={t.text} size={20} strokeWidth={2.2} />
    </Tap>
  );
}

/** Шапка экрана 3.0: кнопка назад/закрыть слева, заголовок, действие справа. Без `onBack` — крупный заголовок («Ещё»). */
export function ScreenHeader({ title, onBack, backIcon = 'back', backLabel = 'Назад', right }:
  { title: string; onBack?: () => void; backIcon?: 'back' | 'close'; backLabel?: string; right?: React.ReactNode }) {
  return (
    <View style={s.header}>
      {onBack ? <RoundButton icon={backIcon} label={backLabel} onPress={onBack} /> : null}
      <Txt accessibilityRole="header" weight="bold" size={onBack ? 22 : 30} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={s.headerTitle}>{title}</Txt>
      {right}
    </View>
  );
}

/** Карточка-список 3.0: panel, радиус 24, разделители между строками (`inset`: 68 под иконку, 16 без неё). */
export function Group({ children, inset = 16 }: { children: React.ReactNode; inset?: number }) {
  const t = useTheme();
  return (
    <View style={[s.group, { backgroundColor: t.panel }]}>
      {React.Children.toArray(children).map((child, i) => (
        <View key={i}>
          {i > 0 ? <View style={{ height: 1, marginLeft: inset, marginRight: 16, backgroundColor: t.line }} /> : null}
          {child}
        </View>
      ))}
    </View>
  );
}

/** Строка списка 3.0: круглая иконка 40, заголовок 16, подпись 13, справа — что угодно; с `onPress` — нажимаемая. */
export function Row({ icon, title, subtitle, right, onPress, onLongPress, disabled, accessibilityLabel, testID }:
  { icon?: IconName; title: string; subtitle?: string | null; right?: React.ReactNode; onPress?: () => void; onLongPress?: () => void;
    disabled?: boolean; accessibilityLabel?: string; testID?: string }) {
  const t = useTheme();
  const body = (
    <>
      {icon ? <View style={[s.rowIcon, { backgroundColor: t.sunken }]}><Icon name={icon} color={t.text} size={20} /></View> : null}
      <View style={s.rowText}>
        <Txt weight="semibold" size={16}>{title}</Txt>
        {subtitle ? <Txt size={13} tone="muted">{subtitle}</Txt> : null}
      </View>
    </>
  );
  // `right` лежит вне нажимаемой области: переключатель или кнопка внутри кнопки недоступны скринридеру.
  return (
    <View style={s.row}>
      {onPress || onLongPress ? (
        <Tap accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} testID={testID} disabled={disabled}
          onPress={onPress} onLongPress={onLongPress} style={s.rowMain}>{body}</Tap>
      ) : <View style={s.rowMain} testID={testID}>{body}</View>}
      {right}
    </View>
  );
}

/** Поле формы. `bare` — без рамки и фона, для строк внутри Card (канвас 2.0: подпись 12 muted над значением). */
export function Field(props: TextInputProps & { label: string; bare?: boolean }) {
  const t = useTheme();
  const { label, style, bare, ...rest } = props;
  return (
    <View style={bare ? s.fieldBare : s.field}>
      <Txt size={bare ? 12 : 13} tone="muted">{label}</Txt>
      <TextField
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
      <TextField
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

/** Главная кнопка 3.0 — чернильная в светлой теме и мятная в тёмной (`primary`); `accent` — мятная в обеих (на тёмной карточке, «Изменить», «Готово»). */
export function Button({ title, label = title, onPress, disabled, busy, secondary, compact, icon, danger, accent }:
  { title: string; /** Для скринридера, если надписи мало (кнопка в строке списка). */ label?: string; onPress: () => void; disabled?: boolean; busy?: boolean; secondary?: boolean; compact?: boolean; icon?: IconName; accent?: boolean;
    /** `soft` — «Удалить» на карточке записи, `solid` — подтверждение удаления в листе. */
    danger?: 'soft' | 'solid' }) {
  const t = useTheme();
  const off = disabled || busy;
  const fg = danger === 'soft' ? t.danger : danger === 'solid' ? t.panel : secondary ? t.text : accent ? t.onAccent : t.onPrimary;
  const bg = danger === 'soft' ? t.dangerSoft : danger === 'solid' ? t.danger : secondary ? t.sunken : accent ? t.accent : t.primary;
  return (
    <Tap
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={[s.button, compact && s.buttonCompact, { backgroundColor: bg }]}>
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon ? <Icon name={icon} color={fg} size={20} strokeWidth={2.2} /> : null}
          <Text style={[s.buttonText, { color: fg }]}>{title}</Text>
        </>
      )}
    </Tap>
  );
}

/** Деление шкалы: цвет проявляется поверх пустого. */
function Segment({ on, color, off }: { on: boolean; color: string; off: string }) {
  const opacity = useAnimatedValue(on ? 1 : 0);
  return <View style={[s.segment, { backgroundColor: off }]}><Animated.View style={[s.segmentFill, { backgroundColor: color, opacity }]} /></View>;
}

/** `hint` — подсказка на месте оценки, пока поле пустое; `bits` — точная энтропия фразы из генератора вместо оценки по символам. */
export function StrengthMeter({ password, onHero, hint = '', bits }: { password: string; onHero?: boolean; hint?: string; bits?: number }) {
  const t = useTheme();
  const score = bits === undefined ? strengthScore(password) : scoreOfBits(bits);
  const level = bits === undefined ? strengthLevel(password) : levelOfScore(score);
  const color = level === 'strong' ? (onHero ? t.accent : t.ok) : level === 'medium' ? (onHero ? t.heroWarn : t.warn) : onHero ? t.heroDanger : t.danger;
  const label = level === 'strong' ? 'Надёжный' : level === 'medium' ? 'Средний' : level === 'weak' ? 'Слабый' : '';
  return (
    <View style={s.meter} accessibilityLabel={label ? `Надёжность пароля: ${label}` : undefined}>
      <View style={s.segments}>
        {[1, 2, 3, 4].map((i) => (
          <Segment key={i} on={i <= score && password !== ''} color={color} off={onHero ? t.heroFill : t.border} />
        ))}
      </View>
      <Text style={[s.chip, { color: label ? color : onHero ? t.heroMute : t.muted, fontFamily: fontFamily.semibold }]}>{label || hint}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 18, paddingVertical: 14, gap: 14 },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3, flexDirection: 'row' },
  knob: { width: 24, height: 24, borderRadius: 12 },
  segmentFill: { flex: 1, borderRadius: 3 },
  title: { letterSpacing: -0.4 },
  body: { lineHeight: 22 },
  card: { borderRadius: radius.card },
  sectionLabel: { paddingTop: 12, paddingHorizontal: 6, textTransform: 'uppercase', letterSpacing: 0.6 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  headerTitle: { flex: 1, letterSpacing: -0.4 },
  group: { borderRadius: radius.card, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingHorizontal: 14 },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  field: { gap: 6 },
  fieldBare: { gap: 3, paddingHorizontal: 14, paddingVertical: 11 },
  inputBare: { fontSize: 15, padding: 0 },
  input: { borderWidth: 1, minHeight: 48, borderRadius: radius.field, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  masterWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 58, paddingLeft: 16, paddingRight: 6, borderRadius: radius.button, borderWidth: 1 },
  masterInput: { flex: 1, fontSize: 17, paddingVertical: 0 },
  masterEye: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  button: { borderRadius: radius.button, minHeight: 56, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  buttonCompact: { minHeight: 44, borderRadius: 22 },
  buttonText: { flexShrink: 1, textAlign: 'center', fontSize: 16, fontFamily: fontFamily.bold },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segments: { flex: 1, flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 5, borderRadius: 3 },
  chip: { fontSize: 13, minWidth: 72, textAlign: 'right' },
});
