import { useColorScheme } from 'react-native';
import { useSettings, type ThemeMode } from '../store/settingsStore';

// Единственный источник цветов, шрифтов и радиусов. Токены — Sanduq 3.0 (docs/design/3.0/src, переменные .light/.dark); экраны не содержат цветовых литералов.
// Имена: panel=surf, sunken=surf2, border=line, text=ink, muted=ink2. accent — мятный #6BE3A4 (заливка, текст на нём — onAccent);
// accentText — читаемый акцент для текста/ссылок (на светлом темнее мятного, контраст >= 4.5).
export const light = {
  bg: '#F3F4F1', panel: '#FFFFFF', chrome: '#F3F4F1', sunken: '#ECEEE9', border: '#E3E5DF', borderStrong: '#D5D8D1', borderField: '#D5D8D1', line: '#E3E5DF',
  text: '#0E0F0C', muted: '#5D615A',
  accent: '#6BE3A4', onAccent: '#0E0F0C', accentSoft: '#E1F6EA', accentText: '#0B7A4D', accentShadow: 'rgba(14,15,12,0.25)',
  ok: '#147A3A', okSoft: '#E3F4E6', warn: '#B26A00', warnSoft: '#FFF1D6', danger: '#C93A2B', dangerSoft: '#FBE6E3',
  scrim: 'rgba(14,15,12,0.5)', handle: '#D5D8D1', sheet: '#FFFFFF',
  toast: '#0E0F0C', toastText: '#F3F4F1', toastIcon: '#6BE3A4', shadow: '#000000',
  nav: '#0E0F0C', navIcon: '#8A8F86', chipOn: '#0E0F0C', onChipOn: '#FFFFFF', swOff: '#D5D8D1', swOn: '#0E0F0C', knobOn: '#6BE3A4', knobOff: '#FFFFFF',
  hero: '#0E0F0C', onHero: '#FFFFFF', heroMute: '#A5AAA0', heroFill: 'rgba(255,255,255,0.12)',
  primary: '#0E0F0C', onPrimary: '#FFFFFF',
  brandBg: '#6BE3A4', onBrand: '#0E0F0C', onBrandMute: 'rgba(14,15,12,0.7)', brandSoft: 'rgba(255,255,255,0.55)', brandDeco: 'rgba(14,15,12,0.08)',
};
export type Theme = typeof light;
export const dark: Theme = {
  bg: '#0B0C0A', panel: '#161814', chrome: '#0B0C0A', sunken: '#22251F', border: '#2A2D27', borderStrong: '#33372F', borderField: '#33372F', line: '#2A2D27',
  text: '#F2F4EE', muted: '#9EA39A',
  accent: '#6BE3A4', onAccent: '#0E0F0C', accentSoft: 'rgba(107,227,164,0.12)', accentText: '#6BE3A4', accentShadow: 'rgba(0,0,0,0.4)',
  ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', warn: '#F5B94A', warnSoft: 'rgba(245,185,74,0.14)', danger: '#FF7A66', dangerSoft: 'rgba(255,122,102,0.14)',
  scrim: 'rgba(0,0,0,0.6)', handle: '#33372F', sheet: '#161814',
  toast: '#F2F4EE', toastText: '#0B0C0A', toastIcon: '#0B7A4D', shadow: '#000000',
  nav: '#1C1F19', navIcon: '#8A8F86', chipOn: '#6BE3A4', onChipOn: '#0E0F0C', swOff: '#33372F', swOn: '#6BE3A4', knobOn: '#0E0F0C', knobOff: '#FFFFFF',
  hero: '#1C1F19', onHero: '#F2F4EE', heroMute: '#9EA39A', heroFill: 'rgba(255,255,255,0.10)',
  primary: '#6BE3A4', onPrimary: '#0E0F0C',
  brandBg: '#0B0C0A', onBrand: '#F2F4EE', onBrandMute: '#9EA39A', brandSoft: '#1C1F19', brandDeco: 'rgba(107,227,164,0.10)',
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
  Onest: require('../../assets/fonts/Onest-Regular.ttf'),
  'Onest-Medium': require('../../assets/fonts/Onest-Medium.ttf'),
  'Onest-SemiBold': require('../../assets/fonts/Onest-SemiBold.ttf'),
  'Onest-Bold': require('../../assets/fonts/Onest-Bold.ttf'),
  'JetBrainsMono-Medium': require('../../assets/fonts/JetBrainsMono-Medium.ttf'),
} as const;

export type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold';
export const fontFamily: Record<FontWeight, string> = {
  regular: 'Onest', medium: 'Onest-Medium', semibold: 'Onest-SemiBold', bold: 'Onest-Bold',
};
export const monoFamily = 'JetBrainsMono-Medium';

/** Радиусы 3.0: карточки 24, кнопки/чипы/поиск — pill, плитка-аватар 12, поле 16, лист/диалог 28. */
export const radius = { tile: 12, tileSm: 11, tileLg: 15, card: 24, field: 16, button: 28, sheet: 28, fab: 28, bio: 28, pill: 999 } as const;

/** Цвета аватаров: буква этим цветом на его же 15% заливке (как в макете). */
export const AVATAR_COLORS = ['#3D7EF0', '#E5487A', '#2FA855', '#1FA6B8', '#F08A24', '#D9A400', '#7A6CF0', '#4285F4'] as const;
export const AVATAR_TINT = '26';
/** Фон под иконкой сайта — светлый в обеих темах: чёрные иконки (GitHub) на тёмном не видны. */
export const SITE_ICON_BG = '#F3F4F1';

/** Стабильный цвет плитки по названию записи. */
export function avatarColor(title: string): string {
  let h = 0;
  for (const ch of title) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/** Буква плитки / заголовка группы списка. */
export const initialOf = (title: string): string => (Array.from(title.trim())[0] ?? '?').toUpperCase();
