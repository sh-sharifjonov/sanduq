import { useColorScheme } from 'react-native';

// Единственный источник цветов, шрифтов и радиусов. Токены — docs/UI.md §1; экраны не содержат цветовых литералов.
// «Мята — не цвет текста на светлом»: ссылки и акценты-текст на светлом — accentText (#0B6B62).
export const light = {
  bg: '#EFEBE2', panel: '#FFFDF8', sunken: '#F4F1EA', border: '#E4DED1', borderStrong: '#CFC7B6',
  text: '#0B2F2C', muted: '#55625E',
  accent: '#0B2F2C', onAccent: '#5EEAD4', accentSoft: '#DCF5EF', accentText: '#0B6B62',
  ok: '#15803D', okSoft: '#E3F4E6', warn: '#B45309', danger: '#DC2626', dangerSoft: '#FDE8E8',
  scrim: 'rgba(11,47,44,0.30)', handle: '#CFC7B6', sheet: '#F7F4EE',
  toast: '#0B2F2C', toastText: '#EAF7F3', toastIcon: '#5EEAD4', shadow: '#0B2F2C',
};
export type Theme = typeof light;
export const dark: Theme = {
  bg: '#061A18', panel: '#0B2522', sunken: '#10302C', border: 'rgba(94,234,212,0.10)', borderStrong: 'rgba(94,234,212,0.22)',
  text: '#EAF2EF', muted: '#93B1AB',
  accent: '#5EEAD4', onAccent: '#0B2F2C', accentSoft: 'rgba(94,234,212,0.14)', accentText: '#5EEAD4',
  ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', warn: '#FBBF24', danger: '#F87171', dangerSoft: 'rgba(248,113,113,0.14)',
  scrim: 'rgba(0,0,0,0.45)', handle: 'rgba(234,242,239,0.25)', sheet: '#0B2522',
  toast: '#EAF2EF', toastText: '#0B2F2C', toastIcon: '#0B6B62', shadow: '#000000',
};

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);

/** Файлы шрифтов (assets/fonts) → имена семейств. На Android вес задаётся семейством, а не fontWeight. */
export const fontFiles = {
  Inter: require('../../assets/fonts/Inter-Regular.ttf'),
  'Inter-Medium': require('../../assets/fonts/Inter-Medium.ttf'),
  'Inter-SemiBold': require('../../assets/fonts/Inter-SemiBold.ttf'),
  'Inter-Bold': require('../../assets/fonts/Inter-Bold.ttf'),
  'JetBrainsMono-Medium': require('../../assets/fonts/JetBrainsMono-Medium.ttf'),
  'Unbounded-SemiBold': require('../../assets/fonts/Unbounded-SemiBold.ttf'),
} as const;

export type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold';
export const fontFamily: Record<FontWeight, string> = {
  regular: 'Inter', medium: 'Inter-Medium', semibold: 'Inter-SemiBold', bold: 'Inter-Bold',
};
export const monoFamily = 'JetBrainsMono-Medium';
export const logoFamily = 'Unbounded-SemiBold';

/** Радиусы из макета: карточки 16, плитки 11–15, кнопки 18, плавающие панели 28, чипы — pill. */
export const radius = { tile: 12, tileSm: 11, tileLg: 15, card: 16, field: 14, button: 18, sheet: 28, pill: 999 } as const;

/** Цвета плиток-аватаров (белая буква на фоне; как в макете — одинаковы в обеих темах). */
export const AVATAR_COLORS = ['#334155', '#0F766E', '#B45309', '#0369A1', '#C2410C', '#1D4ED8', '#6D28D9', '#BE185D'] as const;
export const AVATAR_TEXT = '#FFFFFF';

/** Стабильный цвет плитки по названию записи. */
export function avatarColor(title: string): string {
  let h = 0;
  for (const ch of title) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/** Буква плитки / заголовка группы списка. */
export const initialOf = (title: string): string => (Array.from(title.trim())[0] ?? '?').toUpperCase();
