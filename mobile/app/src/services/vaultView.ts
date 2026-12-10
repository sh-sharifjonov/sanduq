// Представление списка: только склейка API ядра (folderTree, entriesIn, pathOf, tags, search).
import type { FolderNode, Vault, VaultEntry } from '../../../../packages/core/src/sanduq';

export interface ListView {
  title: string;
  /** Путь родителя (для текста при удалении папки): '' — корень. */
  parentName: string;
  subfolders: FolderNode[];
  entries: VaultEntry[];
  tags: { tag: string; count: number }[];
  searching: boolean;
}

export const ROOT_LABEL = 'Все';

function findNode(nodes: FolderNode[], id: string): FolderNode | undefined {
  for (const n of nodes) {
    if (n.folder.id === id) return n;
    const inner = findNode(n.children, id);
    if (inner) return inner;
  }
  return undefined;
}

/** «Работа › Разработка» для записи или папки; корень — «Все». */
export function pathLabel(vault: Vault, folderId: string): string {
  const path = vault.pathOf(folderId);
  return path.length === 0 ? ROOT_LABEL : path.map((f) => f.name).join(' › ');
}

export function pathLabelOfEntry(vault: Vault, e: VaultEntry): string {
  return pathLabel(vault, e.folderId);
}

/** null — папки больше нет (удалена на этом или другом устройстве). */
export function buildListView(vault: Vault, folderId: string, query: string, tag: string | null): ListView | null {
  const tree = vault.folderTree;
  const node = folderId === '' ? undefined : findNode(tree, folderId);
  if (folderId !== '' && !node) return null;
  const path = vault.pathOf(folderId);
  const parentName = path.length >= 2 ? path[path.length - 2].name : ROOT_LABEL;
  const base = { title: node ? node.folder.name : 'Sanduq', parentName, tags: vault.tags };
  const hasTag = (e: VaultEntry) => tag === null || e.tags.includes(tag);

  if (query.trim() !== '') {
    return { ...base, subfolders: [], entries: vault.search(query).filter(hasTag), searching: true };
  }
  if (tag !== null) {
    return { ...base, subfolders: [], entries: vault.entriesIn(folderId, true).filter(hasTag), searching: false };
  }
  return {
    ...base,
    subfolders: node ? node.children : tree,
    entries: vault.entriesIn(folderId, false),
    searching: false,
  };
}
