// Модель главного экрана: чипы папок (фильтр), список A–Z, недавние. Чистые функции без React.
import type { FolderNode, Vault, VaultEntry } from '../../../../packages/core/src/sanduq';
import { initialOf } from '../ui/theme';

export interface FolderChip { id: string; name: string; count: number }

/** Склонение по числу: 1 запись, 2 записи, 5 записей, 11 записей, 21 запись. */
export function plural(n: number, [one, few, many]: [string, string, string]): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

export const recordsWord = (n: number) => plural(n, ['запись', 'записи', 'записей']);

export type ListRow =
  | { kind: 'letter'; letter: string }
  | { kind: 'entry'; entry: VaultEntry; first: boolean; last: boolean };

export interface HomeView {
  /** Всего живых записей (чип «Все»). */
  total: number;
  /** Ряды чипов: корневые папки, затем подпапки выбранной папки и т.д. */
  chipRows: FolderChip[][];
  /** Id папок от корня до выбранной (выделенные чипы); [] — «Все». */
  selectedPath: string[];
  /** Фактически выбранная папка ('' — все); удалённая папка сбрасывается в ''. */
  folderId: string;
  searching: boolean;
  /** Чип ★ активен: список — только избранные. */
  favoritesOnly: boolean;
  rows: ListRow[];
  entryCount: number;
}

function pathNodes(nodes: FolderNode[], id: string): FolderNode[] | null {
  for (const n of nodes) {
    if (n.folder.id === id) return [n];
    const inner = pathNodes(n.children, id);
    if (inner) return [n, ...inner];
  }
  return null;
}

const toChips = (nodes: FolderNode[]): FolderChip[] =>
  nodes.map((n) => ({ id: n.folder.id, name: n.folder.name, count: n.totalEntryCount }));

/** Буква раздела списка: Ё живёт в разделе «Е» (в русской индексации), чтобы раздел не дублировался. */
export const sectionLetterOf = (title: string): string => {
  const ch = initialOf(title);
  return ch === 'Ё' ? 'Е' : ch;
};

/** Записи по алфавиту с буквами-группами; в поиске — плоско, порядок поиска сохраняется. */
export function listRows(entries: VaultEntry[], searching: boolean): ListRow[] {
  if (searching) return entries.map((entry, i) => ({ kind: 'entry', entry, first: i === 0, last: i === entries.length - 1 }));
  // Сортировка по букве раздела, затем по названию: localeCompare с sensitivity base считает Е и Ё
  // одинаковыми по первой букве и мог вплетать Ё между Е — раздел «Е» появлялся дважды.
  const sorted = [...entries].sort((a, b) => {
    const la = sectionLetterOf(a.title);
    const lb = sectionLetterOf(b.title);
    if (la !== lb) return la.localeCompare(lb, 'ru');
    return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
  });
  const rows: ListRow[] = [];
  sorted.forEach((entry, i) => {
    const letter = sectionLetterOf(entry.title);
    const first = i === 0 || sectionLetterOf(sorted[i - 1]!.title) !== letter;
    const last = i === sorted.length - 1 || sectionLetterOf(sorted[i + 1]!.title) !== letter;
    if (first) rows.push({ kind: 'letter', letter });
    rows.push({ kind: 'entry', entry, first, last });
  });
  return rows;
}

/** Непустой запрос — поиск по всему хранилищу (фильтр папки игнорируется).
 *  `favoritesOnly` — только избранные (чип ★), тоже поверх фильтра папки. */
export function buildHomeView(vault: Vault, folderId: string, query: string, favorites?: { ids: readonly string[]; only: boolean }): HomeView {
  const tree = vault.folderTree;
  const path = folderId === '' ? [] : pathNodes(tree, folderId) ?? [];
  const selected = path.length === 0 ? '' : folderId;

  const chipRows: FolderChip[][] = [toChips(tree)];
  for (const n of path) if (n.children.length > 0) chipRows.push(toChips(n.children));

  const searching = query.trim() !== '';
  const onlyFavorites = !searching && favorites?.only === true;
  let entries: VaultEntry[];
  if (searching) entries = vault.search(query);
  else if (onlyFavorites) {
    const wanted = new Set(favorites!.ids);
    entries = vault.entriesList.filter((e) => wanted.has(e.id));
  } else entries = vault.entriesIn(selected, true);
  return {
    total: vault.entriesList.length,
    chipRows,
    selectedPath: path.map((n) => n.folder.id),
    folderId: selected,
    searching,
    favoritesOnly: onlyFavorites,
    rows: listRows(entries, searching),
    entryCount: entries.length,
  };
}

/** Идентификаторы недавних → живые записи (удалённые пропускаются), порядок сохраняется. */
export function resolveRecents(vault: Vault, ids: readonly string[]): VaultEntry[] {
  const out: VaultEntry[] = [];
  for (const id of ids) {
    const e = vault.find(id);
    if (e) out.push(e);
  }
  return out;
}

// --- свайп влево по строке: копировать логин ---
export const SWIPE_COMMIT_PX = 72;
/** Жест забирает движение, только если оно явно горизонтальное и влево (иначе — прокрутка списка). */
export const isLeftSwipeStart = (dx: number, dy: number): boolean => dx < -12 && Math.abs(dx) > Math.abs(dy) * 2;
export const isSwipeCommit = (dx: number): boolean => dx <= -SWIPE_COMMIT_PX;
