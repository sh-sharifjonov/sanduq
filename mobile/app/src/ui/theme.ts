import { useColorScheme } from 'react-native';

// Токены из docs/UI.md §1.
const light = {
  bg: '#EDF1F0', panel: '#FFFFFF', sunken: '#F3F6F6', border: '#E2E8E7', text: '#0E1918', muted: '#566866',
  accent: '#0F766E', onAccent: '#FFFFFF', accentSoft: '#E1F2EF', ok: '#15803D', okSoft: '#E5F5EA', danger: '#DC2626',
};
const dark: typeof light = {
  bg: '#070B0B', panel: '#0F1515', sunken: '#161E1E', border: 'rgba(255,255,255,0.07)', text: '#ECF3F2', muted: '#8EA29F',
  accent: '#2DD4BF', onAccent: '#04201C', accentSoft: 'rgba(45,212,191,0.13)', ok: '#4ADE80', okSoft: 'rgba(74,222,128,0.12)', danger: '#F87171',
};
export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
