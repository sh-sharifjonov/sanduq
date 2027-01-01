// Модель главного экрана: чипы папок (фильтр), список A–Z. Чистые функции без React.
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
export const codesWord = (n: number) => plural(n, ['код', 'кода', 'кодов']);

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
  entries: VaultEntry[];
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

/** Буква для сортировки: Ё идёт вместе с «Е», как в русской индексации. */
export const sectionLetterOf = (title: string): string => {
  const ch = initialOf(title);
  return ch === 'Ё' ? 'Е' : ch;
};

// Один Collator на все сравнения: localeCompare с локалью готовит его заново на каждое сравнение.
const byLetter = new Intl.Collator('ru');
const byTitle = new Intl.Collator('ru', { sensitivity: 'base' });

/** По алфавиту: сначала буква (Е = Ё), затем название — иначе Ё вплеталась бы между Е. */
export const sortByTitle = (entries: readonly VaultEntry[]): VaultEntry[] =>
  entries.map((entry) => ({ entry, letter: sectionLetterOf(entry.title) }))
    .sort((a, b) => (a.letter === b.letter ? 0 : byLetter.compare(a.letter, b.letter)) || byTitle.compare(a.entry.title, b.entry.title))
    .map((x) => x.entry);

/** Непустой запрос — поиск по всему хранилищу (фильтр папки игнорируется).
 *  `favoritesOnly` — только избранные (чип ★), тоже поверх фильтра папки. */
export function buildHomeView(vault: Vault, folderId: string, query: string, favorites?: { ids: readonly string[]; only: boolean }): HomeView {
  const all = vault.entriesList;
  // Чипы в поиске не видны: дерево папок на каждую набранную букву не строим. Порядок поиска сохраняется.
  if (query.trim() !== '') {
    return { total: all.length, chipRows: [], selectedPath: [], folderId, searching: true, favoritesOnly: false, entries: vault.search(query) };
  }
  const tree = vault.folderTree;
  const path = folderId === '' ? [] : pathNodes(tree, folderId) ?? [];
  const selected = path.length === 0 ? '' : folderId;

  const chipRows: FolderChip[][] = [toChips(tree)];
  for (const n of path) if (n.children.length > 0) chipRows.push(toChips(n.children));

  const favoritesOnly = favorites?.only === true;
  const wanted = new Set(favorites?.ids);
  const entries = favoritesOnly ? all.filter((e) => wanted.has(e.id)) : selected === '' ? all : vault.entriesIn(selected, true);
  return {
    total: all.length,
    chipRows,
    selectedPath: path.map((n) => n.folder.id),
    folderId: selected,
    searching: false,
    favoritesOnly,
    entries: sortByTitle(entries),
  };
}

// --- свайп влево по строке: копировать логин ---
export const SWIPE_COMMIT_PX = 72;
/** Жест забирает движение, только если оно явно горизонтальное и влево (иначе — прокрутка списка). */
export const isLeftSwipeStart = (dx: number, dy: number): boolean => dx < -12 && Math.abs(dx) > Math.abs(dy) * 2;
export const isSwipeCommit = (dx: number): boolean => dx <= -SWIPE_COMMIT_PX;
