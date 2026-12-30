// Локальные настройки приложения (не секреты): в файле settings.json рядом с хранилищем.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { expoVaultFs, LocalVaultStore, type VaultFs } from '../sync/LocalVaultStore';
import { expoFolderFs } from '../sync/folderFs';
import { ExternalVaultFolder, vaultLocation, type FolderFs, type VaultLocation } from '../sync/vaultLocation';

export const SETTINGS_FILE_NAME = 'settings.json';
export const AUTOLOCK_DEFAULT_SECONDS = 30;
export const AUTOLOCK_MAX_SECONDS = 300;
/** Варианты в Настройках (0 = сразу при уходе в фон). */
export const AUTOLOCK_OPTIONS_SECONDS: readonly number[] = [0, 15, 30, 60, 120, 300];

/** Тема UI.md §1: светлая / тёмная / системная (по умолчанию — системная). */
export type ThemeMode = 'light' | 'dark' | 'system';
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];
export const DEFAULT_THEME_MODE: ThemeMode = 'system';

/** Палитра (UI.md §1), сочетается с любой темой. */
export const PALETTES = ['emerald', 'graphite', 'aurora'] as const;
export type Palette = (typeof PALETTES)[number];
export const DEFAULT_PALETTE: Palette = 'emerald';

export interface AppSettings {
  autolockSeconds: number;
  themeMode: ThemeMode;
  palette: Palette;
  /** «Хранить копию на устройстве» (офлайн-доступ). По умолчанию выкл: база читается из Drive (решение владельца). */
  keepLocalCopy: boolean;
  /** Android: SAF-папка пользователя для vault.sanduq; null — приватная папка приложения (по умолчанию). */
  localFolderUri: string | null;
  /** Загружать иконки сайтов через Google (ADR 0010). Только для этого устройства: другое не должно менять, что оно отправляет. */
  siteIcons: boolean;
}
export const DEFAULT_SETTINGS: AppSettings = {
  keepLocalCopy: false,
  localFolderUri: null,
  autolockSeconds: AUTOLOCK_DEFAULT_SECONDS,
  themeMode: DEFAULT_THEME_MODE,
  palette: DEFAULT_PALETTE,
  siteIcons: true,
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
    const s = v as { autolockSeconds?: unknown; themeMode?: unknown; palette?: unknown; keepLocalCopy?: unknown; localFolderUri?: unknown; siteIcons?: unknown };
    return {
      autolockSeconds: clampAutolockSeconds(s.autolockSeconds),
      themeMode: parseThemeMode(s.themeMode),
      palette: PALETTES.find((p) => p === s.palette) ?? DEFAULT_PALETTE,
      keepLocalCopy: s.keepLocalCopy === true,
      localFolderUri: typeof s.localFolderUri === 'string' && s.localFolderUri !== '' ? s.localFolderUri : null,
      siteIcons: s.siteIcons !== false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsState extends AppSettings {
  loaded: boolean;
  /** Зеркало в выбранной папке не обновилось (доступ отозван / папка удалена); приватная копия цела. */
  localFolderLost: boolean;
  load(): Promise<void>;
  setAutolockSeconds(seconds: number): Promise<void>;
  setThemeMode(mode: ThemeMode): Promise<void>;
  setPalette(palette: Palette): Promise<void>;
  setKeepLocalCopy(keep: boolean): Promise<void>;
  setSiteIcons(on: boolean): Promise<void>;
  /** Выбор папки зеркала. 'imported' — приватной копии не было, файл из папки принят; 'invalid' — в папке не файл Sanduq; 'unsupported' — не Android; 'cancelled' — отказ; 'error' — не удалось (всё осталось как было). */
  chooseLocalFolder(): Promise<'ok' | 'imported' | 'invalid' | 'cancelled' | 'unsupported' | 'error'>;
  useDefaultLocalFolder(): Promise<'ok' | 'error'>;
}

export function createSettingsStore(fs: VaultFs, folderFs: FolderFs = expoFolderFs, location: VaultLocation = vaultLocation): UseBoundStore<StoreApi<SettingsState>> {
  const path = () => fs.documentDirectory + SETTINGS_FILE_NAME;
  const persist = async (s: AppSettings) => {
    const { autolockSeconds, themeMode, palette, keepLocalCopy, localFolderUri, siteIcons } = s;
    try { await fs.write(path(), JSON.stringify({ autolockSeconds, themeMode, keepLocalCopy, ...(palette === DEFAULT_PALETTE ? {} : { palette }), ...(siteIcons ? {} : { siteIcons }), ...(localFolderUri ? { localFolderUri } : {}) })); } catch { /* останется до закрытия приложения */ }
  };
  return create<SettingsState>((set, get) => {
  location.onLost = () => set({ localFolderLost: true });   // приватная копия цела; зеркало обновится, когда папка снова доступна
  return {
    ...DEFAULT_SETTINGS,
    loaded: false,
    localFolderLost: false,
    async load() {
      if (get().loaded) return;
      let s = DEFAULT_SETTINGS;
      try { if (await fs.exists(path())) s = parseSettings(await fs.read(path())); } catch { /* значения по умолчанию */ }
      location.folder = s.localFolderUri && folderFs.available ? new ExternalVaultFolder(folderFs, s.localFolderUri) : null;
      set({ ...s, loaded: true });
    },
    async setAutolockSeconds(seconds) {
      const autolockSeconds = clampAutolockSeconds(seconds);
      set({ autolockSeconds });
      await persist({ ...get(), autolockSeconds });
    },
    async setThemeMode(themeMode) {
      set({ themeMode });
      await persist({ ...get(), themeMode });
    },
    async setPalette(palette) {
      set({ palette });
      await persist({ ...get(), palette });
    },
    async setKeepLocalCopy(keepLocalCopy) {
      set({ keepLocalCopy });
      await persist({ ...get(), keepLocalCopy });
    },
    async setSiteIcons(siteIcons) {
      set({ siteIcons });
      await persist({ ...get(), siteIcons });
    },
    async chooseLocalFolder() {
      if (!folderFs.available) return 'unsupported';
      const uri = await folderFs.pick().catch(() => null);
      if (!uri) return 'cancelled';
      const target = new ExternalVaultFolder(folderFs, uri);
      let imported = false;
      try {
        const r = await new LocalVaultStore(fs, location).importFrom(target);
        if (r === 'invalid') return 'invalid';
        imported = r === 'imported';
      } catch { return 'error'; }
      const r = await relocate(uri);
      return r === 'ok' && imported ? 'imported' : r;
    },
    useDefaultLocalFolder: () => relocate(null),
  };
  async function relocate(uri: string | null): Promise<'ok' | 'error'> {
    try { await new LocalVaultStore(fs, location).switchMirror(uri ? new ExternalVaultFolder(folderFs, uri) : null); } catch { return 'error'; }
    set({ localFolderUri: uri, localFolderLost: false });
    await persist({ ...get(), localFolderUri: uri });
    return 'ok';
  }
  });
}

export const useSettings = createSettingsStore(expoVaultFs);
