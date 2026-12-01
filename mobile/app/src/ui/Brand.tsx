import React from 'react';
import { Text, View } from 'react-native';
import Svg, { G, Path, Rect, Circle } from 'react-native-svg';
import { logoFamily, useTheme } from './theme';

/** Знак приложения (концепт «a», сундук): плитка #0B2F2C + мятный контур — как assets/icon/icon.svg. Цвета знака фиксированы брендом. */
const MARK_BG = '#0B2F2C';
const MARK_FG = '#5EEAD4';

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width={1024} height={1024} rx={230} fill={MARK_BG} />
      <G transform="translate(0 -24)" fill="none" stroke={MARK_FG} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M232 474 V430 C232 330 362 282 512 282 C662 282 792 330 792 430 V474 Z" strokeWidth={44} />
        <Path d="M232 474 H792 V748 Q792 790 750 790 H274 Q232 790 232 748 Z" strokeWidth={44} />
        <Path d="M290 560 V532 H318 M734 560 V532 H706 M290 704 V732 H318 M734 704 V732 H706" strokeWidth={32} />
        <Rect x={458} y={420} width={108} height={128} rx={26} fill={MARK_BG} strokeWidth={38} />
        <Circle cx={512} cy={476} r={14} fill={MARK_FG} stroke="none" />
        <Rect x={504} y={482} width={16} height={34} rx={8} fill={MARK_FG} stroke="none" />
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
