import { useColorScheme } from 'react-native';
import { useSettings, type ThemeMode } from '../store/settingsStore';

// Единственный источник цветов, шрифтов и радиусов. Токены — Sanduq 2.0 (docs/design/2.0, Mobile.dc.html); экраны не содержат цветовых литералов.
// Соответствие именам канваса: panel=card, sunken=field, chrome=barBg, accentSoft=soft, accentText=link, border=hair, borderStrong=hair2.
// ok/warn/danger — не из канваса: оставлены с запасом контраста для текста (UI.md §6.3).
export const light = {
  bg: '#F2F2F7', panel: '#FFFFFF', chrome: '#F8F8FA', sunken: '#E9E9EE', border: '#D1D1D6', borderStrong: '#C7C7CC', borderField: '#8E8E93', line: '#EFEFF2',
  text: '#1D1D1F', muted: '#6E6E73',
  accent: '#047857', onAccent: '#FFFFFF', accentSoft: '#E3F3EB', accentText: '#047857', accentShadow: 'rgba(4,120,87,0.35)',
  ok: '#147A3A', okSoft: '#E3F4E6', warn: '#B45309', warnSoft: '#FEF5E7', danger: '#C81E1E', dangerSoft: '#FDE8E8',
  scrim: 'rgba(0,0,0,0.35)', handle: '#C7C7CC', sheet: '#F2F2F7',
  toast: '#1D1D1F', toastText: '#F5F5F7', toastIcon: '#30D158', shadow: '#000000',
};
export type Theme = typeof light;
export const dark: Theme = {
  bg: '#000000', panel: '#1C1C1E', chrome: '#121214', sunken: '#1C1C1E', border: 'rgba(255,255,255,0.12)', borderStrong: 'rgba(255,255,255,0.30)', borderField: '#636366', line: 'rgba(255,255,255,0.08)',
  text: '#F5F5F7', muted: '#98989D',
  accent: '#30D158', onAccent: '#052E1B', accentSoft: 'rgba(48,209,88,0.14)', accentText: '#4ADE9A', accentShadow: 'rgba(48,209,88,0.35)',
  ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', warn: '#FBBF24', warnSoft: 'rgba(251,191,36,0.14)', danger: '#F87171', dangerSoft: 'rgba(248,113,113,0.14)',
  scrim: 'rgba(0,0,0,0.55)', handle: 'rgba(255,255,255,0.30)', sheet: '#000000',
  toast: '#F5F5F7', toastText: '#1D1D1F', toastIcon: '#047857', shadow: '#000000',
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

/** Радиусы канваса 2.0: карточки/поля/кнопки/FAB 14, плитка списка 10, «недавние» 11, чипы 16 (pill), лист 22, биометрия 24. */
export const radius = { tile: 10, tileSm: 11, tileLg: 15, card: 14, field: 14, button: 14, sheet: 22, fab: 14, bio: 24, pill: 999 } as const;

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
