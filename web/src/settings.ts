// Non-secret settings in IndexedDB (SECURITY.md §4.2). Values are clamped on read: the store is not protected.
import type { KeyValue } from './sync/kvLocalStorage';
import { desktopPlatform } from './desktopSecure';

export type Theme = 'system' | 'light' | 'dark';
/** Colour set (theme.css); works with every theme. */
export const PALETTES = ['emerald', 'graphite', 'aurora'] as const;
export type Palette = (typeof PALETTES)[number];
export type Look = Pick<Settings, 'theme' | 'palette'>;
export interface Settings {
  /** Minutes of inactivity; 0 = never (desktop only: «Только при перезапуске»). */
  autoLockMin: number;
  hiddenLockSec: number;
  theme: Theme;
  palette: Palette;
  /** Electron only: lock when the window is minimised (UI.md §5.12). */
  lockOnMinimize: boolean;
  /** Electron only: lock when the screen locks or the computer sleeps (on by default). */
  lockOnSleep: boolean;
  /** Electron only: the window button hides into the tray. Off by default on Linux: GNOME shows no tray icon to come back from. */
  closeToTray: boolean;
  /** Seconds until a copied password is wiped from the clipboard (UI.md §5.9, 10–300). */
  clipboardClearSec: number;
  /** Electron only: load site icons through Google (ADR 0010). Per device: another device must not change what this one sends. */
  siteIcons: boolean;
}

export const DEFAULT_SETTINGS: Settings = { autoLockMin: 5, hiddenLockSec: 30, theme: 'system', palette: 'emerald', lockOnMinimize: false, lockOnSleep: true, closeToTray: desktopPlatform() !== 'linux', clipboardClearSec: 30, siteIcons: true };
const KEY = 'settings';

const int = (v: unknown, min: number, max: number, def: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;

export function normalize(o: Partial<Record<keyof Settings, unknown>>): Settings {
  const d = DEFAULT_SETTINGS;
  return {
    autoLockMin: o.autoLockMin === 0 ? 0 : int(o.autoLockMin, 1, 60, d.autoLockMin), // only an explicit 0 means never
    hiddenLockSec: int(o.hiddenLockSec, 0, 300, d.hiddenLockSec),
    theme: o.theme === 'light' || o.theme === 'dark' ? o.theme : 'system',
    palette: PALETTES.find((p) => p === o.palette) ?? d.palette,
    lockOnMinimize: o.lockOnMinimize === true,
    lockOnSleep: o.lockOnSleep !== false,
    closeToTray: typeof o.closeToTray === 'boolean' ? o.closeToTray : d.closeToTray,
    clipboardClearSec: int(o.clipboardClearSec, 10, 300, d.clipboardClearSec),
    siteIcons: o.siteIcons !== false,
  };
}

export async function loadSettings(kv: KeyValue): Promise<Settings> {
  try {
    const raw = await kv.get(KEY);
    return normalize(typeof raw === 'string' ? (JSON.parse(raw) as object) : {});
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(kv: KeyValue, s: Settings): Promise<void> {
  try {
    await kv.set(KEY, JSON.stringify(s));
  } catch { /* the setting works for this tab; nothing secret is lost */ }
}
