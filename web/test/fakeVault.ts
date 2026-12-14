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

/** Mutable like the real Vault: add/update/delete change what the getters return. */
export function fakeVault(entries: VaultEntry[], initialFolders: VaultFolder[] = []): VaultView {
  const folders = [...initialFolders];
  const all = [...entries];
  const live = () => all.filter((e) => !e.deleted).sort((a, b) => a.title.localeCompare(b.title));
  let seq = 0;
  return {
    get entriesList() { return live(); },
    search: (q) => {
      const n = q.trim().toLowerCase();
      return n === '' ? live() : live().filter((e) => [e.title, e.username, e.url, ...e.tags].some((v) => v.toLowerCase().includes(n)));
    },
    entriesIn: (id) => live().filter((e) => e.folderId === id),
    get folderTree(): FolderNode[] {
      const build = (parentId: string, depth: number): FolderNode[] => folders.filter((f) => f.parentId === parentId).map((f) => {
        const children = build(f.id, depth + 1);
        const n = live().filter((e) => e.folderId === f.id).length;
        return { folder: f, depth, children, entryCount: n, totalEntryCount: n + children.reduce((x, c) => x + c.totalEntryCount, 0) };
      });
      return build('', 1);
    },
    get tags() {
      const counts = new Map<string, number>();
      for (const e of live()) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
      return [...counts].map(([tag, count]) => ({ tag, count }));
    },
    pathOf: (id) => folders.filter((f) => f.id === id),
    find: (id) => live().find((e) => e.id === id),
    add: (draft) => {
      const e = entry({ ...draft, id: `new-${++seq}`, title: draft.title ?? '', updatedAt: Date.now(), createdAt: Date.now() });
      all.push(e);
      return e;
    },
    update: (changed) => {
      const i = all.findIndex((e) => e.id === changed.id);
      if (i < 0) throw new Error('not found');
      all[i] = { ...changed, updatedAt: Date.now() };
      return all[i]!;
    },
    delete: (id) => { const e = all.find((x) => x.id === id); if (e) e.deleted = true; },
    addFolder: (name, parentId = '') => {
      const f = { ...folder(`g${++seq}`, name), parentId };
      folders.push(f);
      return f;
    },
    renameFolder: (id, name) => {
      const i = folders.findIndex((f) => f.id === id);
      folders[i] = { ...folders[i]!, name };
      return folders[i]!;
    },
    moveFolder: (id, parentId) => {
      if (parentId === 'deep') throw new RangeError('depth'); // stands in for core's nesting limit
      const i = folders.findIndex((f) => f.id === id);
      folders[i] = { ...folders[i]!, parentId };
      return folders[i]!;
    },
    deleteFolder: (id) => {
      folders.splice(folders.findIndex((f) => f.id === id), 1);
      for (const e of all) if (e.folderId === id) e.folderId = ''; // like core: contents go up to the parent (the root here)
    },
    lock: vi.fn() as never,
  };
}
