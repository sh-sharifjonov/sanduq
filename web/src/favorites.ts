// Favourites: ONLY entry ids in localStorage (non-secret, like the column set; same rule as mobile favoritesStore).
// Names, logins and passwords are never stored here, and the vault file is not touched.
export const FAVORITES_KEY = 'sanduq.favorites';

export function toggleFavorite(ids: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** A corrupt or foreign value gives an empty set; only non-empty strings are taken. */
export function parseFavorites(raw: string | null): Set<string> {
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    return Array.isArray(v) ? new Set(v.filter((x): x is string => typeof x === 'string' && x !== '')) : new Set();
  } catch {
    return new Set();
  }
}

export function readFavorites(): Set<string> {
  try { return parseFavorites(window.localStorage.getItem(FAVORITES_KEY)); } catch { return new Set(); }
}

export function writeFavorites(ids: ReadonlySet<string>): void {
  try { window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([...ids])); } catch { /* works for this tab */ }
}
