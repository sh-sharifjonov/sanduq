// Недавние записи: ТОЛЬКО идентификаторы (до 8, свежие первыми) в локальном файле приложения.
// Названия, логины, пароли здесь не хранятся.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { expoVaultFs, type VaultFs } from '../sync/LocalVaultStore';

export const RECENTS_FILE_NAME = 'recents.json';
export const MAX_RECENTS = 8;

/** id — в начало, без дублей, не больше max. */
export function pushRecent(ids: readonly string[], id: string, max = MAX_RECENTS): string[] {
  return [id, ...ids.filter((x) => x !== id)].slice(0, max);
}

/** Испорченный/чужой файл — пустой список. Принимаются только непустые строки. */
export function parseRecents(raw: string, max = MAX_RECENTS): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === 'string' && x !== '').slice(0, max);
  } catch {
    return [];
  }
}

export interface RecentsState {
  ids: string[];
  loaded: boolean;
  load(): Promise<void>;
  /** Запись открыта или скопирована: поднять наверх и сохранить. */
  touch(id: string): Promise<void>;
}

export function createRecentsStore(fs: VaultFs): UseBoundStore<StoreApi<RecentsState>> {
  const path = () => fs.documentDirectory + RECENTS_FILE_NAME;
  const persist = async (ids: string[]) => {
    try { await fs.write(path(), JSON.stringify(ids)); } catch { /* недавние — удобство, сбой не критичен */ }
  };
  return create<RecentsState>((set, get) => ({
    ids: [],
    loaded: false,
    async load() {
      if (get().loaded) return;
      let ids: string[] = [];
      try { if (await fs.exists(path())) ids = parseRecents(await fs.read(path())); } catch { /* пусто */ }
      set({ loaded: true, ids });
    },
    async touch(id) {
      if (!get().loaded) await get().load();
      const ids = pushRecent(get().ids, id);
      set({ ids });
      await persist(ids);
    },
  }));
}

export const useRecents = createRecentsStore(expoVaultFs);
