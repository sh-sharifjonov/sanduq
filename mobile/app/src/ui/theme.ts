import { useColorScheme } from 'react-native';
import { useSettings, type ThemeMode } from '../store/settingsStore';

// Единственный источник цветов, шрифтов и радиусов. Токены — docs/UI.md §1 (палитра индиго); экраны не содержат цветовых литералов.
// Ссылки и акцент-текст — accentText (контраст ≥ 4.5:1 на panel), а не accent.
export const light = {
  bg: '#F2F2F8', panel: '#FFFFFF', chrome: '#F6F6FB', sunken: '#F4F4FA', border: '#E3E3EE', borderStrong: '#C9C9DA', borderField: '#8686A3',
  text: '#16163A', muted: '#5E5E7A',
  accent: '#3B3BD6', onAccent: '#FFFFFF', accentSoft: '#E8E8FB', accentText: '#3434C2',
  ok: '#147A3A', okSoft: '#E3F4E6', warn: '#B45309', warnSoft: '#FEF5E7', danger: '#C81E1E', dangerSoft: '#FDE8E8',
  scrim: 'rgba(22,22,58,0.30)', handle: '#C9C9DA', sheet: '#F6F6FB',
  toast: '#16163A', toastText: '#EDEDF7', toastIcon: '#8E8EFF', shadow: '#16163A',
};
export type Theme = typeof light;
export const dark: Theme = {
  bg: '#0E0E1A', panel: '#15152A', chrome: '#121224', sunken: '#1B1B33', border: 'rgba(142,142,255,0.12)', borderStrong: 'rgba(142,142,255,0.26)', borderField: '#6464A0',
  text: '#EDEDF7', muted: '#9A9AB8',
  accent: '#8E8EFF', onAccent: '#0E0E1A', accentSoft: 'rgba(142,142,255,0.16)', accentText: '#A9A9FF',
  ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', warn: '#FBBF24', warnSoft: 'rgba(251,191,36,0.14)', danger: '#F87171', dangerSoft: 'rgba(248,113,113,0.14)',
  scrim: 'rgba(0,0,0,0.45)', handle: 'rgba(237,237,247,0.25)', sheet: '#15152A',
  toast: '#EDEDF7', toastText: '#16163A', toastIcon: '#3434C2', shadow: '#000000',
};

/** Тема по настройке (светлая/тёмная/системная) и системной схеме; переключение мгновенное (UI.md §1). */
export const resolveTheme = (mode: ThemeMode, system: 'light' | 'dark' | null | undefined): Theme =>
  (mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode) === 'dark' ? dark : light;

export const useTheme = (): Theme => {
  const mode = useSettings((s) => s.themeMode);
  const system = useColorScheme();
  return resolveTheme(mode, system);
};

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
