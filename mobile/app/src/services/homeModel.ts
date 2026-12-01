// Модель главного экрана: чипы папок (фильтр), список A–Z, недавние. Чистые функции без React.
import type { FolderNode, Vault, VaultEntry } from '../../../core/src/sanduq';
import { initialOf } from '../ui/theme';

export interface FolderChip { id: string; name: string; count: number }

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

/** Записи по алфавиту с буквами-группами; в поиске — плоско, порядок поиска сохраняется. */
export function listRows(entries: VaultEntry[], searching: boolean): ListRow[] {
  if (searching) return entries.map((entry, i) => ({ kind: 'entry', entry, first: i === 0, last: i === entries.length - 1 }));
  const sorted = [...entries].sort((a, b) => a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' }));
  const rows: ListRow[] = [];
  sorted.forEach((entry, i) => {
    const letter = initialOf(entry.title);
    const first = i === 0 || initialOf(sorted[i - 1]!.title) !== letter;
    const last = i === sorted.length - 1 || initialOf(sorted[i + 1]!.title) !== letter;
    if (first) rows.push({ kind: 'letter', letter });
    rows.push({ kind: 'entry', entry, first, last });
  });
  return rows;
}

/** Непустой запрос — поиск по всему хранилищу (фильтр папки игнорируется). */
export function buildHomeView(vault: Vault, folderId: string, query: string): HomeView {
  const tree = vault.folderTree;
  const path = folderId === '' ? [] : pathNodes(tree, folderId) ?? [];
  const selected = path.length === 0 ? '' : folderId;

  const chipRows: FolderChip[][] = [toChips(tree)];
  for (const n of path) if (n.children.length > 0) chipRows.push(toChips(n.children));

  const searching = query.trim() !== '';
  const entries = searching ? vault.search(query) : vault.entriesIn(selected, true);
  return {
    total: vault.entriesList.length,
    chipRows,
    selectedPath: path.map((n) => n.folder.id),
    folderId: selected,
    searching,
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
