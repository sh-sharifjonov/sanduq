// Password-manager CSV → entries with folder paths; and the Chrome-compatible export (+ folder column).
import { MAX_FOLDER_DEPTH, MAX_FOLDER_NAME_LENGTH, type VaultEntry } from 'sanduq-core/src/sanduq';
import { CsvError, parseCsv, writeCsv } from './csv';
import { safeUrl } from './useClipboard';

export type CsvFormat = 'chrome' | 'bitwarden' | 'keepassxc';
export type ImportedEntry = Pick<VaultEntry, 'title' | 'username' | 'password' | 'url' | 'notes'> & { path: string[] };
export interface ImportPlan {
  format: CsvFormat;
  entries: ImportedEntry[];
  /** Distinct folder paths including parents ("A", "A/B"). */
  folderPaths: string[];
  /** Entries whose url is not http(s): kept as text, never rendered as a link. */
  nonHttpUrls: number;
}

export const MAX_CSV_BYTES = 5 * 1024 * 1024;

/** "Root/A//B" → ["A","B"] for KeePassXC (leading Root dropped). Names are cut to the vault's limits, never fail. */
function toPath(group: string, dropRoot: boolean): string[] {
  const parts = group.split('/').map((p) => p.trim()).filter((p) => p !== '');
  if (dropRoot && parts[0] === 'Root') parts.shift();
  return parts.slice(0, MAX_FOLDER_DEPTH).map((p) => p.slice(0, MAX_FOLDER_NAME_LENGTH));
}

export function parseImport(text: string): ImportPlan {
  const table = parseCsv(text);
  const head = table[0]?.map((h) => h.trim().toLowerCase());
  if (!head) throw new CsvError('empty');
  const idx = (name: string) => head.indexOf(name);
  const has = (...names: string[]) => names.every((n) => idx(n) >= 0);
  const get = (r: string[], name: string) => r[idx(name)] ?? '';
  let format: CsvFormat;
  let map: (r: string[]) => ImportedEntry;
  if (has('login_uri', 'login_username', 'login_password')) {
    format = 'bitwarden';
    map = (r) => ({ title: get(r, 'name'), username: get(r, 'login_username'), password: get(r, 'login_password'),
      url: get(r, 'login_uri').split('\n', 1)[0]!.trim(), notes: get(r, 'notes'), path: toPath(get(r, 'folder'), false) });
  } else if (has('group', 'title', 'username', 'password')) {
    format = 'keepassxc';
    map = (r) => ({ title: get(r, 'title'), username: get(r, 'username'), password: get(r, 'password'),
      url: get(r, 'url').trim(), notes: get(r, 'notes'), path: toPath(get(r, 'group'), true) });
  } else if (has('name', 'url', 'username', 'password')) {
    format = 'chrome';
    map = (r) => ({ title: get(r, 'name'), username: get(r, 'username'), password: get(r, 'password'),
      url: get(r, 'url').trim(), notes: get(r, 'note') || get(r, 'notes'), path: toPath(get(r, 'folder'), false) });
  } else {
    throw new CsvError('unknown format');
  }
  const entries = table.slice(1).map(map);
  const folders = new Set<string>();
  for (const e of entries) for (let i = 1; i <= e.path.length; i++) folders.add(e.path.slice(0, i).join('/'));
  return { format, entries, folderPaths: [...folders], nonHttpUrls: entries.filter((e) => e.url !== '' && safeUrl(e.url) === null).length };
}

/** Chrome columns + folder. Plain text: the caller must warn that the file is unencrypted. */
export function exportCsv(entries: readonly VaultEntry[], folderPath: (id: string) => string): string {
  return writeCsv([
    ['name', 'url', 'username', 'password', 'note', 'folder'],
    ...entries.map((e) => [e.title, e.url, e.username, e.password, e.notes, e.folderId ? folderPath(e.folderId) : '']),
  ]);
}
