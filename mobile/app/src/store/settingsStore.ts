// Локальные настройки приложения (не секреты): в файле settings.json рядом с хранилищем — как «недавние».
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { expoVaultFs, type VaultFs } from '../sync/LocalVaultStore';

export const SETTINGS_FILE_NAME = 'settings.json';
export const AUTOLOCK_DEFAULT_SECONDS = 30;
export const AUTOLOCK_MAX_SECONDS = 300;
/** Варианты в Настройках (0 = сразу при уходе в фон). */
export const AUTOLOCK_OPTIONS_SECONDS: readonly number[] = [0, 15, 30, 60, 120, 300];

/** Тема UI.md §1: светлая / тёмная / системная (по умолчанию — системная). */
export type ThemeMode = 'light' | 'dark' | 'system';
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];
export const DEFAULT_THEME_MODE: ThemeMode = 'system';

export interface AppSettings {
  autolockSeconds: number;
  themeMode: ThemeMode;
}
export const DEFAULT_SETTINGS: AppSettings = {
  autolockSeconds: AUTOLOCK_DEFAULT_SECONDS,
  themeMode: DEFAULT_THEME_MODE,
};

/** Целое 0…300; всё прочее (NaN, строка) — значение по умолчанию, вне диапазона — ближайшая граница. */
export function clampAutolockSeconds(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return AUTOLOCK_DEFAULT_SECONDS;
  return Math.min(AUTOLOCK_MAX_SECONDS, Math.max(0, Math.round(v)));
}

/** Неизвестное значение — «системная». */
export function parseThemeMode(v: unknown): ThemeMode {
  return v === 'light' || v === 'dark' || v === 'system' ? v : DEFAULT_THEME_MODE;
}

/** Испорченный/чужой файл — настройки по умолчанию. */
export function parseSettings(raw: string): AppSettings {
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return DEFAULT_SETTINGS;
    const s = v as { autolockSeconds?: unknown; themeMode?: unknown };
    return {
      autolockSeconds: clampAutolockSeconds(s.autolockSeconds),
      themeMode: parseThemeMode(s.themeMode),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsState extends AppSettings {
  loaded: boolean;
  load(): Promise<void>;
  setAutolockSeconds(seconds: number): Promise<void>;
  setThemeMode(mode: ThemeMode): Promise<void>;
}

export function createSettingsStore(fs: VaultFs): UseBoundStore<StoreApi<SettingsState>> {
  const path = () => fs.documentDirectory + SETTINGS_FILE_NAME;
  const persist = async (s: AppSettings) => {
    try { await fs.write(path(), JSON.stringify(s)); } catch { /* останется до закрытия приложения */ }
  };
  return create<SettingsState>((set, get) => ({
    ...DEFAULT_SETTINGS,
    loaded: false,
    async load() {
      if (get().loaded) return;
      let s = DEFAULT_SETTINGS;
      try { if (await fs.exists(path())) s = parseSettings(await fs.read(path())); } catch { /* значения по умолчанию */ }
      set({ ...s, loaded: true });
    },
    async setAutolockSeconds(seconds) {
      const autolockSeconds = clampAutolockSeconds(seconds);
      set({ autolockSeconds });
      await persist({ autolockSeconds, themeMode: get().themeMode });
    },
    async setThemeMode(themeMode) {
      set({ themeMode });
      await persist({ autolockSeconds: get().autolockSeconds, themeMode });
    },
  }));
}

export const useSettings = createSettingsStore(expoVaultFs);
