import { useColorScheme } from 'react-native';
import { useSettings, type Palette, type ThemeMode } from '../store/settingsStore';

// Единственный источник цветов, шрифтов и радиусов: экраны не содержат цветовых литералов. Палитры 4.0 — docs/UI.md §1, те же значения, что в web/src/theme.css.
// accent — мятная заливка мелких действий (текст на ней — onAccent), primary — основная кнопка, accentText — читаемый акцент для текста и ссылок, sel — мягкое выделение.
interface Colors {
  bg: string; panel: string; sunken: string; border: string; borderStrong: string; text: string; muted: string;
  primary: string; onPrimary: string; accent: string; accentSoft: string; accentText: string; sel: string; onSel: string;
  hero: string; heroEnd: string; heroMute: string;
  /** Свечение в верхнем и нижнем углах экрана (только «Аврора»). */
  glow?: [string, string];
}
const COLORS: Record<Palette, { light: Colors; dark: Colors }> = {
  emerald: {
    light: { bg: '#F3F8F5', panel: '#FFFFFF', sunken: '#E6F0EB', border: '#DFE9E4', borderStrong: '#C9D7D0', text: '#0D1A14', muted: '#526459',
      primary: '#0B6B4A', onPrimary: '#FFFFFF', accent: '#7FE3B2', accentSoft: '#DCF3E7', accentText: '#0B6B4A', sel: '#D6F1E3', onSel: '#07432F',
      hero: '#0C6447', heroEnd: '#06352A', heroMute: '#B4DCCB' },
    dark: { bg: '#08110D', panel: '#101D17', sunken: '#192A22', border: '#1F3229', borderStrong: '#2C4639', text: '#EAF5EF', muted: '#8FA99C',
      primary: '#5FDCA0', onPrimary: '#052417', accent: '#6BE3A4', accentSoft: '#163528', accentText: '#6FE3AB', sel: '#17402F', onSel: '#C6F7DE',
      hero: '#0D5A40', heroEnd: '#082F22', heroMute: '#A6CFBD' },
  },
  graphite: {
    light: { bg: '#F4F5F7', panel: '#FFFFFF', sunken: '#E9EBF0', border: '#E3E5EA', borderStrong: '#CED2DA', text: '#14161A', muted: '#5A616D',
      primary: '#0A7A53', onPrimary: '#FFFFFF', accent: '#8BE8BB', accentSoft: '#E3F5EC', accentText: '#0A7A53', sel: '#E4E7ED', onSel: '#14161A',
      hero: '#23272F', heroEnd: '#14161A', heroMute: '#A9AFBB' },
    dark: { bg: '#0E1013', panel: '#171A1F', sunken: '#22262D', border: '#262A32', borderStrong: '#363C47', text: '#EEF0F4', muted: '#959CA9',
      primary: '#4FD69A', onPrimary: '#06231A', accent: '#5FDCA4', accentSoft: '#1B2F28', accentText: '#5FDCA4', sel: '#2A2F38', onSel: '#FFFFFF',
      hero: '#20252C', heroEnd: '#191C22', heroMute: '#959CA9' },
  },
  aurora: {
    light: { bg: '#EEF5F7', panel: '#FFFFFF', sunken: '#E0EEF0', border: '#D8E6E9', borderStrong: '#C0D3D7', text: '#0B1B1D', muted: '#4A6165',
      primary: '#0A6E63', onPrimary: '#FFFFFF', accent: '#7BE5C3', accentSoft: '#D3F2EA', accentText: '#0A6E63', sel: '#CFEEE6', onSel: '#06382F',
      hero: '#0B6152', heroEnd: '#0A4A66', heroMute: '#BFE3E4', glow: ['#BFF2DB', '#C4E2FA'] },
    dark: { bg: '#070D12', panel: '#13212A', sunken: '#1C2F39', border: '#213640', borderStrong: '#304A56', text: '#ECF6F7', muted: '#93ABAF',
      primary: '#54DFB0', onPrimary: '#04231D', accent: '#66E4B9', accentSoft: '#143A35', accentText: '#66E4B9', sel: '#154039', onSel: '#DFFCF1',
      hero: '#0B5A4B', heroEnd: '#0A3B52', heroMute: '#A9D0D4', glow: ['#0D4638', '#0C344B'] },
  },
};

const makeTheme = (c: Colors, isDark: boolean) => ({
  bg: c.bg, bgImage: c.glow && `linear-gradient(155deg, ${c.glow[0]} 0%, ${c.bg} 38%, ${c.bg} 66%, ${c.glow[1]} 100%)`,
  panel: c.panel, chrome: c.bg, sunken: c.sunken, border: c.border, borderStrong: c.borderStrong, borderField: c.borderStrong, line: c.border,
  text: c.text, muted: c.muted,
  accent: c.accent, onAccent: '#0E0F0C', accentSoft: c.accentSoft, accentText: c.accentText, accentShadow: isDark ? 'rgba(0,0,0,0.4)' : 'rgba(14,15,12,0.25)',
  ...(isDark
    ? { ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', warn: '#F5B94A', warnSoft: 'rgba(245,185,74,0.14)', danger: '#FF7A66', dangerSoft: 'rgba(255,122,102,0.14)', scrim: 'rgba(0,0,0,0.6)' }
    : { ok: '#147A3A', okSoft: '#E3F4E6', warn: '#B26A00', warnSoft: '#FFF1D6', danger: '#C93A2B', dangerSoft: '#FBE6E3', scrim: 'rgba(14,15,12,0.5)' }),
  handle: c.borderStrong, sheet: c.panel,
  toast: c.text, toastText: c.bg, toastIcon: isDark ? '#0B6B4A' : c.accent, shadow: '#000000',
  nav: isDark ? c.sunken : c.heroEnd, navIcon: isDark ? c.muted : c.heroMute, chipOn: c.sel, onChipOn: c.onSel, swOff: c.borderStrong, swOn: c.primary, knobOn: c.onPrimary, knobOff: '#FFFFFF',
  // тёмная карточка (хранилище, пароль, код) и приветствие; градиент лежит поверх сплошного hero
  hero: c.hero, heroImage: `linear-gradient(140deg, ${c.hero}, ${c.heroEnd})`, onHero: '#FFFFFF', heroMute: c.heroMute, heroFill: 'rgba(255,255,255,0.14)', heroDeco: 'rgba(255,255,255,0.05)',
  heroDanger: '#FFC4BA', heroWarn: '#FFD98A',
  primary: c.primary, onPrimary: c.onPrimary,
});
export type Theme = ReturnType<typeof makeTheme>;
export const THEMES: Record<Palette, { light: Theme; dark: Theme }> = {
  emerald: { light: makeTheme(COLORS.emerald.light, false), dark: makeTheme(COLORS.emerald.dark, true) },
  graphite: { light: makeTheme(COLORS.graphite.light, false), dark: makeTheme(COLORS.graphite.dark, true) },
  aurora: { light: makeTheme(COLORS.aurora.light, false), dark: makeTheme(COLORS.aurora.dark, true) },
};
/** Палитра по умолчанию. */
export const { light, dark } = THEMES.emerald;

/** Тема по настройке (светлая/тёмная/системная), системной схеме и палитре; переключение мгновенное (UI.md §1). */
export const resolveTheme = (mode: ThemeMode, system: 'light' | 'dark' | null | undefined, palette: Palette = 'emerald'): Theme =>
  THEMES[palette][(mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode)];

export const useTheme = (): Theme => {
  const mode = useSettings((s) => s.themeMode);
  const palette = useSettings((s) => s.palette);
  const system = useColorScheme();
  return resolveTheme(mode, system, palette);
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
