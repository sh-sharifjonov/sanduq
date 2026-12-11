// Non-secret settings in IndexedDB (SECURITY.md §4.2). Values are clamped on read: the store is not protected.
import type { KeyValue } from './sync/kvLocalStorage';

export type Theme = 'system' | 'light' | 'dark';
export interface Settings {
  autoLockMin: number;
  hiddenLockSec: number;
  theme: Theme;
  /** Electron only: lock when the window is minimised (UI.md §5.12). */
  lockOnMinimize: boolean;
  /** Seconds until a copied password is wiped from the clipboard (UI.md §5.9, 10–300). */
  clipboardClearSec: number;
}

export const DEFAULT_SETTINGS: Settings = { autoLockMin: 5, hiddenLockSec: 30, theme: 'system', lockOnMinimize: false, clipboardClearSec: 30 };
const KEY = 'settings';

const int = (v: unknown, min: number, max: number, def: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;

export function normalize(o: Partial<Record<keyof Settings, unknown>>): Settings {
  const d = DEFAULT_SETTINGS;
  return {
    autoLockMin: int(o.autoLockMin, 1, 60, d.autoLockMin),
    hiddenLockSec: int(o.hiddenLockSec, 0, 300, d.hiddenLockSec),
    theme: o.theme === 'light' || o.theme === 'dark' ? o.theme : 'system',
    lockOnMinimize: o.lockOnMinimize === true,
    clipboardClearSec: int(o.clipboardClearSec, 10, 300, d.clipboardClearSec),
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
