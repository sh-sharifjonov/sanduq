// Локальные настройки приложения (не секреты): в файле settings.json рядом с хранилищем — как «недавние».
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { expoVaultFs, type VaultFs } from '../sync/LocalVaultStore';

export const SETTINGS_FILE_NAME = 'settings.json';
export const AUTOLOCK_DEFAULT_SECONDS = 30;
export const AUTOLOCK_MAX_SECONDS = 300;
/** Варианты в Настройках (0 = сразу при уходе в фон). */
export const AUTOLOCK_OPTIONS_SECONDS: readonly number[] = [0, 15, 30, 60, 120, 300];

export interface AppSettings {
  autolockSeconds: number;
}
export const DEFAULT_SETTINGS: AppSettings = { autolockSeconds: AUTOLOCK_DEFAULT_SECONDS };

/** Целое 0…300; всё прочее (NaN, строка) — значение по умолчанию, вне диапазона — ближайшая граница. */
export function clampAutolockSeconds(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return AUTOLOCK_DEFAULT_SECONDS;
  return Math.min(AUTOLOCK_MAX_SECONDS, Math.max(0, Math.round(v)));
}

/** Испорченный/чужой файл — настройки по умолчанию. */
export function parseSettings(raw: string): AppSettings {
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return DEFAULT_SETTINGS;
    return { autolockSeconds: clampAutolockSeconds((v as { autolockSeconds?: unknown }).autolockSeconds) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsState extends AppSettings {
  loaded: boolean;
  load(): Promise<void>;
  setAutolockSeconds(seconds: number): Promise<void>;
}

export function createSettingsStore(fs: VaultFs): UseBoundStore<StoreApi<SettingsState>> {
  const path = () => fs.documentDirectory + SETTINGS_FILE_NAME;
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
      try { await fs.write(path(), JSON.stringify({ autolockSeconds })); } catch { /* останется до закрытия приложения */ }
    },
  }));
}

export const useSettings = createSettingsStore(expoVaultFs);
