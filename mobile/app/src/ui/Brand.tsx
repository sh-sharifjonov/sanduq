import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

/** Знак приложения 3.1 (docs/design/3.1): тёмный сундук с замком на мятной плитке — как assets/icon/icon.svg. Цвета знака фиксированы брендом. */
export const MARK_BG = '#6BE3A4';
const MARK_FG = '#0E0F0C';

/** Полоса и замок во всю плитку. */
const TILE_PATH =
  'M0 378H327.4C347.1 335.5 390.1 306 440 306H584C633.9 306 676.9 335.5 696.6 378H1024V434H708V610C708 678.5 652.5 734 584 734H440C371.5 734 316 678.5 316 610V434H0ZM590 456C590 412.9 555.1 378 512 378C468.9 378 434 412.9 434 456C434 484 448.8 508.6 471 522.4L455 626Q453.5 639.1 459.3 645.6Q465.1 652 478 652H546Q558.9 652 564.7 645.6Q570.5 639.1 569 626L553 522.4C575.2 508.6 590 484 590 456Z';
/** Самостоятельный сундук без плитки (как assets/icon/glyph.svg). */
const GLYPH_PATH =
  'M1024 434V792C1024 920.1 920.1 1024 792 1024H232C103.9 1024 0 920.1 0 792V434H316V610C316 678.5 371.5 734 440 734H584C652.5 734 708 678.5 708 610V434H1024ZM232 0H792C920.1 0 1024 103.9 1024 232V378H696.6C676.9 335.5 633.9 306 584 306H440C390.1 306 347.1 335.5 327.4 378H0V232C0 103.9 103.9 0 232 0ZM590 456C590 484 575.2 508.6 553 522.4L569 626Q570.5 639.1 564.7 645.6Q558.9 652 546 652H478Q465.1 652 459.3 645.6Q453.5 639.1 455 626L471 522.4C448.8 508.6 434 484 434 456C434 412.9 468.9 378 512 378C555.1 378 590 412.9 590 456Z';

/** `inverted` — чернильная плитка с мятным знаком (приветствие, макет 05); `bare` — тёмный сундук без плитки, для мятного фона. */
export function Logo({ size = 30, inverted, bare }: { size?: number; inverted?: boolean; bare?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {!bare && <Rect width={1024} height={1024} rx={232} fill={inverted ? MARK_FG : MARK_BG} />}
      <Path fill={inverted ? MARK_BG : MARK_FG} d={bare ? GLYPH_PATH : TILE_PATH} />
    </Svg>
  );
}
