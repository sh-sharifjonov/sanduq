import type { FolderNode, VaultEntry, VaultFolder } from 'sanduq-core/src/sanduq';
import { vi } from 'vitest';
import type { VaultView } from '../src/main/MainScreen';

// jsdom's realm breaks libsodium (see vaultJob.test.ts), so the UI tests use this small in-memory stand-in.
export function entry(o: Partial<VaultEntry> & { id: string; title: string }): VaultEntry {
  return { username: '', password: '', url: '', folderId: '', notes: '', tags: [], createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000, deleted: false, ...o };
}

export const folder = (id: string, name: string): VaultFolder =>
  ({ id, name, parentId: '', createdAt: 1, updatedAt: 1, deleted: false });

export function fakeVault(entries: VaultEntry[], folders: VaultFolder[] = []): VaultView {
  const list = [...entries].sort((a, b) => a.title.localeCompare(b.title));
  const count = (id: string) => list.filter((e) => e.folderId === id).length;
  const tree: FolderNode[] = folders.map((f) => ({ folder: f, depth: 1, children: [], entryCount: count(f.id), totalEntryCount: count(f.id) }));
  const tagCounts = new Map<string, number>();
  for (const e of list) for (const t of e.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  return {
    entriesList: list,
    search: (q) => {
      const n = q.trim().toLowerCase();
      return n === '' ? list : list.filter((e) => [e.title, e.username, e.url, ...e.tags].some((v) => v.toLowerCase().includes(n)));
    },
    entriesIn: (id) => list.filter((e) => e.folderId === id),
    folderTree: tree,
    tags: [...tagCounts].map(([tag, c]) => ({ tag, count: c })),
    pathOf: (id) => folders.filter((f) => f.id === id),
    find: (id) => list.find((e) => e.id === id),
    lock: vi.fn() as never,
  };
}
