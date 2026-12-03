// Избранное: ТОЛЬКО идентификаторы записей в локальном файле приложения (как «недавние»).
// Названия, логины, пароли здесь не хранятся.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { expoVaultFs, type VaultFs } from '../sync/LocalVaultStore';

export const FAVORITES_FILE_NAME = 'favorites.json';

/** Добавить/убрать id; порядок вставки сохраняется. */
export function toggleFavorite(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Испорченный/чужой файл — пустой список. Принимаются только непустые строки. */
export function parseFavorites(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === 'string' && x !== '');
  } catch {
    return [];
  }
}

export interface FavoritesState {
  ids: string[];
  loaded: boolean;
  load(): Promise<void>;
  /** Переключить избранное и сохранить. */
  toggle(id: string): Promise<void>;
}

export function createFavoritesStore(fs: VaultFs): UseBoundStore<StoreApi<FavoritesState>> {
  const path = () => fs.documentDirectory + FAVORITES_FILE_NAME;
  const persist = async (ids: string[]) => {
    try { await fs.write(path(), JSON.stringify(ids)); } catch { /* избранное — удобство, сбой не критичен */ }
  };
  return create<FavoritesState>((set, get) => ({
    ids: [],
    loaded: false,
    async load() {
      if (get().loaded) return;
      let ids: string[] = [];
      try { if (await fs.exists(path())) ids = parseFavorites(await fs.read(path())); } catch { /* пусто */ }
      set({ loaded: true, ids });
    },
    async toggle(id) {
      if (!get().loaded) await get().load();
      const ids = toggleFavorite(get().ids, id);
      set({ ids });
      await persist(ids);
    },
  }));
}

export const useFavorites = createFavoritesStore(expoVaultFs);
