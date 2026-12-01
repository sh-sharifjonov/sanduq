import React from 'react';
import { Text, View } from 'react-native';
import Svg, { G, Path, Rect, Circle } from 'react-native-svg';
import { logoFamily, useTheme } from './theme';

/** Знак приложения: белый сундук на индиго — как assets/brand/sanduq-icon.svg. Цвета знака фиксированы брендом. */
export const MARK_BG = '#3B3BD6';
const MARK_FG = '#FFFFFF';

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width={1024} height={1024} rx={230} fill={MARK_BG} />
      <G transform="translate(0 -20)">
        <Path fill={MARK_FG} d="M262 760 V470 C262 360 372 300 512 300 C652 300 762 360 762 470 V760 Q762 800 722 800 H302 Q262 800 262 760 Z" />
        <Rect x={240} y={500} width={544} height={26} fill={MARK_BG} />
        <Circle cx={512} cy={600} r={30} fill={MARK_BG} />
        <Rect x={498} y={610} width={28} height={64} rx={14} fill={MARK_BG} />
      </G>
    </Svg>
  );
}

/** Знак + слово «sanduq» шрифтом Unbounded (единственное место его применения). */
export function Wordmark({ size = 18, mark = true, onLongPress }: { size?: number; mark?: boolean; onLongPress?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {mark ? <Logo size={Math.round(size * 1.67)} /> : null}
      <Text accessibilityRole="header" onLongPress={onLongPress} style={{ fontFamily: logoFamily, fontSize: size, letterSpacing: -0.4, color: t.text }}>sanduq</Text>
    </View>
  );
}
