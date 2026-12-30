import React, { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** Фон заставки и заглушки конфиденциальности (как в app.json) — середина градиента плитки. */
export const MARK_BG = '#0C6245';

/** Знак 4.0 — те же контуры и цвета, что в assets/icon/icon.svg: крышка и корпус сундука складываются в букву S. Цвета фиксированы брендом. */
const LID = 'M256 456V452A196 196 0 0 1 452 256H732A76 76 0 0 1 808 332V408A76 76 0 0 1 732 484H284A28 28 0 0 1 256 456Z';
const BODY = 'M768 568V572A196 196 0 0 1 572 768H292A76 76 0 0 1 216 692V616A76 76 0 0 1 292 540H740A28 28 0 0 1 768 568Z';

/** `bare` — знак без плитки, для фона MARK_BG. */
export function Logo({ size = 30, bare }: { size?: number; bare?: boolean }) {
  const id = useId();   // градиенты нескольких знаков на экране не должны делить имя
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id={`${id}tile`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={1024} y2={1024}>
          <Stop offset={0} stopColor="#12805A" />
          <Stop offset={1} stopColor="#07432F" />
        </LinearGradient>
        <LinearGradient id={`${id}mint`} gradientUnits="userSpaceOnUse" x1={256} y1={256} x2={808} y2={484}>
          <Stop offset={0} stopColor="#A4F5CB" />
          <Stop offset={1} stopColor="#3FCB86" />
        </LinearGradient>
      </Defs>
      {!bare && <Rect width={1024} height={1024} rx={232} fill={`url(#${id}tile)`} />}
      <Path fill={`url(#${id}mint)`} d={LID} />
      <Path fill="#FFFFFF" d={BODY} />
    </Svg>
  );
}
