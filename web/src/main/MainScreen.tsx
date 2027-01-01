import { Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type DragEvent as ReactDragEvent } from 'react';
import type { FolderNode, Vault, VaultEntry } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import { PALETTES, type Theme } from '../settings';
import { safeUrl, useClipboard } from './useClipboard';
import { Confirm, DeleteConfirm, EntryEditor, GeneratorDialog, type EntryDraft, type FolderOption, type Generate } from './Editor';
import { toggleBackupCode } from 'sanduq-core/src/backupCodes';
import { DetailLine, MASK } from './DetailLine';
import { CodesView } from './CodesView';
import { OtpAddDialog } from './OtpAdd';
import { TrashView } from './TrashView';
import { MenuBar, type MenuDef, type MenuItem } from './MenuBar';
import { useDesktopMenu } from './desktopMenu';
import { GroupNameDialog, HelpDialog, PickDialog, PopupMenu } from './KpParts';
import { ExportCsvDialog, ImportDialog, downloadSanduq, type TransferPort } from './Transfer';
import { SyncBanner, SyncStatusText, type SyncView } from './SyncStatus';
import { ClearSearch } from './ClearSearch';
import { Icon, type IconName } from './Icon';
import { Avatar } from './avatar';
import { passwordHealth } from './health';
import { readFavorites, toggleFavorite, writeFavorites } from '../favorites';
import { Logo } from '../Logo';
import { createPortal } from 'react-dom';
import { isDesktopShell, findKeyHint } from '../desktopSecure';
import { ThemeContext } from '../shellContext';
import './main.css';
import './design2.css';

export type VaultView = Pick<Vault, 'entriesList' | 'search' | 'entriesIn' | 'folderTree' | 'pathOf' | 'find' | 'lock' | 'add' | 'update' | 'trashList' | 'entryState' | 'trash' | 'restore' | 'delete' | 'emptyTrash' | 'addFolder' | 'renameFolder' | 'moveFolder' | 'deleteFolder'>;

type Filter = { kind: 'all' } | { kind: 'folder'; id: string; name: string } | { kind: 'recent' } | { kind: 'fav' } | { kind: 'weak' } | { kind: 'reused' } | { kind: 'codes' } | { kind: 'trash' };
type SortKey = 'title' | 'username' | 'url' | 'notes' | 'createdAt' | 'updatedAt';

/** Clicks that keep the selected rows: the rows, their details, and the buttons, menus and dialogs that act on them. Choosing another section does not. */
const KEEPS_SELECTION = '[role=row], .kp-detail, .kp-sep, button:not([role=treeitem], .hchip), a, [role=menu], [role=listbox], .modal-scrim';
const RECENT_MS = 30 * 24 * 3600 * 1000;
const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem }, { value: 'light', label: strings.themeLight }, { value: 'dark', label: strings.themeDark },
];
const NARROW = '(max-width: 767px)';
const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

function useNarrow(): boolean {
  const mq = () => (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null);
  const [narrow, setNarrow] = useState(() => mq()?.matches ?? false);
  useEffect(() => {
    const m = mq();
    if (!m) return;
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** `#/vault/<id>` — the entry page on narrow screens, closed by the browser's Back (UI.md §5.5). */
function useHashEntry(): string | null {
  const read = () => /^#\/vault\/(.+)$/.exec(window.location.hash)?.[1] ?? null;
  const [id, setId] = useState(read);
  useEffect(() => {
    const on = () => setId(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return id;
}

const flatten = (nodes: FolderNode[]): FolderNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);
const hasSelection = () => (window.getSelection()?.toString() ?? '') !== '';

export interface MainScreenProps {
  vault: VaultView;
  onLock: () => void;
  /** «Выйти»: lock and sign out of Google. Absent when there is no Google sign-in. */
  onSignOut?: () => void;
  /** Persists the browser copy after every edit (and schedules the upload). Rejects when the copy cannot be written. */
  onSaved?: () => Promise<void> | void;
  generate: Generate;
  sync?: SyncView;
  /** Bumped when a sync merge changed the vault behind the UI's back. */
  revision?: number;
  /** Ms until the inactivity lock; shown in the status bar (UI.md §5.4). */
  lockMsLeft?: () => number;
  /** Import/export (File menu); without it the items are not shown. */
  transfer?: TransferPort;
  /** Set to true while the open editor has unsaved changes (read by the lock to warn on the unlock screen). */
  draftDirty?: { current: boolean };
  /** Seconds until a copied password is wiped (Settings, 10–300). */
  clipboardSec?: number;
  /** Electron: the local `.sanduq` file (File menu «Открыть файл…», «Сохранить как…», name in the status bar). */
  file?: { path: string | null; open(): Promise<void>; saveAs(): Promise<void> };
}

function LockCountdown({ msLeft }: { msLeft: () => number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.ceil(msLeft() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setSec(Math.max(0, Math.ceil(msLeft() / 1000))), 1000);
    return () => clearInterval(t);
  }, [msLeft]);
  return <span aria-hidden="true">{strings.lockIn(sec)}</span>;
}

const DETAILS_KEY = 'sanduq.detailsPanel'; // non-secret view setting
function readDetails(): boolean {
  try { return window.localStorage.getItem(DETAILS_KEY) !== 'off'; } catch { return true; }
}
function writeDetails(on: boolean) {
  try { window.localStorage.setItem(DETAILS_KEY, on ? 'on' : 'off'); } catch { /* works for this tab */ }
}
const firstLine = (s: string) => s.split('\n', 1)[0] ?? '';

// «Вид → Колонки»: Название и Логин есть всегда; остальные — по флажкам, набор в localStorage (не секрет).
type OptCol = 'password' | 'url' | 'notes' | 'createdAt' | 'updatedAt';
const OPT_COLS: { key: OptCol; label: string; width: string; sort?: SortKey }[] = [
  { key: 'password', label: strings.colPassword, width: '110px' },
  { key: 'url', label: strings.colUrl, width: 'minmax(80px, 1fr)', sort: 'url' },
  { key: 'notes', label: strings.colNotes, width: 'minmax(80px, 1.2fr)', sort: 'notes' },
  { key: 'createdAt', label: strings.colCreated, width: '126px', sort: 'createdAt' },
  { key: 'updatedAt', label: strings.colChanged, width: '126px', sort: 'updatedAt' },
];
const COLS_KEY = 'sanduq.columns';
const DEFAULT_COLS: OptCol[] = ['password', 'url', 'notes', 'updatedAt'];
function readCols(): OptCol[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(COLS_KEY) ?? 'null');
    if (Array.isArray(v)) return OPT_COLS.map((c) => c.key).filter((k) => v.includes(k));
  } catch { /* default */ }
  return DEFAULT_COLS;
}
// Column order (optional columns only) and widths in px (any column): local, not secret.
const ORDER_KEY = 'sanduq.colorder';
const WIDTHS_KEY = 'sanduq.colwidths';
const ALL_KEYS: OptCol[] = OPT_COLS.map((c) => c.key);
const MIN_COL = 40;
function readOrder(): OptCol[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(ORDER_KEY) ?? 'null');
    if (Array.isArray(v)) {
      const known = [...new Set(v.filter((k): k is OptCol => ALL_KEYS.includes(k as OptCol)))];
      return [...known, ...ALL_KEYS.filter((k) => !known.includes(k))];
    }
  } catch { /* default */ }
  return ALL_KEYS;
}
function readWidths(): Record<string, number> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(WIDTHS_KEY) ?? 'null');
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).filter(([k, w]) => (k === 'title' || k === 'username' || ALL_KEYS.includes(k as OptCol)) && typeof w === 'number' && w >= MIN_COL));
    }
  } catch { /* default */ }
  return {};
}
const store = (key: string, v: unknown) => { try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* works for this tab */ } };
function writeCols(cols: OptCol[]) {
  try { window.localStorage.setItem(COLS_KEY, JSON.stringify(cols)); } catch { /* works for this tab */ }
}

// Высота панели сведений: 80 px … 50% высоты области; запоминается (не секрет).
const HEIGHT_KEY = 'sanduq.detailsHeight';
const MIN_DETAIL = 80;
function readHeight(): number {
  try {
    const n = Number(window.localStorage.getItem(HEIGHT_KEY));
    if (Number.isFinite(n) && n >= MIN_DETAIL) return Math.round(n);
  } catch { /* default */ }
  return 210; // two rows of field pills (design 3.0)
}
function writeHeight(n: number) {
  try { window.localStorage.setItem(HEIGHT_KEY, String(n)); } catch { /* works for this tab */ }
}

// Свёрнутые группы дерева: id в localStorage (не секрет).
const COLLAPSED_KEY = 'sanduq.collapsedGroups';
function readCollapsed(): Set<string> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? 'null');
    if (Array.isArray(v)) return new Set(v.filter((x): x is string => typeof x === 'string'));
  } catch { /* default */ }
  return new Set();
}
function writeCollapsed(c: Set<string>) {
  try { window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...c])); } catch { /* works for this tab */ }
}

type DialogState = { kind: 'editor'; entry: VaultEntry | null }
  | { kind: 'groupName'; id: string | null; parentId: string; parentName: string; initial: string } | { kind: 'groupDelete'; node: FolderNode } | { kind: 'groupMove'; node: FolderNode } | { kind: 'help'; tab: 'shortcuts' | 'about' } | { kind: 'generator' } | { kind: 'delete'; entry: VaultEntry } | { kind: 'deleteMany'; entries: VaultEntry[] } | { kind: 'move'; entries: VaultEntry[] } | { kind: 'import' } | { kind: 'exportCsv' } | { kind: 'otpAdd' };

export function MainScreen({ vault, onLock, onSignOut, onSaved, generate, sync, revision = 0, lockMsLeft, transfer, draftDirty, clipboardSec, file }: MainScreenProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'title', dir: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [rev, setRev] = useState(0); // the vault is mutated in place: this re-reads it
  const [notice, setNotice] = useState<string | null>(null);
  const [details, setDetails] = useState(readDetails);
  const [cols, setCols] = useState(readCols);
  const [order, setOrder] = useState(readOrder);
  const [widths, setWidths] = useState(readWidths);
  const [dropFid, setDropFid] = useState<string | null>(null); // group under the dragged entries
  const dragIds = useRef<string[] | null>(null); // ids only, never entry data
  const dragFid = useRef<string | null>(null); // group dragged in the tree
  const dragCol = useRef<OptCol | null>(null);
  const [detailH, setDetailH] = useState(readHeight);
  const [sel, setSel] = useState<Set<string>>(() => new Set()); // multi-select (≥ 768 px); empty = only the focused row
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [favs, setFavs] = useState(readFavorites); // entry ids only, localStorage (favorites.ts)
  const anchor = useRef<string | null>(null);
  const modDown = useRef(false); // a Ctrl/Shift mouse press must not move the single selection via focus
  const pendingFocus = useRef<string | null>(null);
  const [popup, setPopup] = useState<{ x: number; y: number; label: string; items: MenuItem[] } | null>(null);
  const kpMain = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const narrow = useNarrow();
  const pageId = useHashEntry();
  const clip = useClipboard(clipboardSec);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);

  const all = useMemo(() => vault.entriesList, [vault, rev, revision]);
  const folders = useMemo(() => flatten(vault.folderTree), [vault, rev, revision]);
  const health = useMemo(() => passwordHealth(all), [all]);
  const trash = useMemo(() => vault.trashList, [vault, rev, revision]);
  const coded = useMemo(() => all.filter((e) => e.totp !== '').sort((a, b) => collator.compare(a.title, b.title)), [all]);
  const inTrash = filter.kind === 'trash' && query.trim() === '';
  const inCodes = filter.kind === 'codes' && query.trim() === '';
  const ownList = inTrash || inCodes; // sections with their own rows: no table, no details panel
  const favCount = all.filter((e) => favs.has(e.id)).length;
  function toggleFav(id: string) {
    const next = toggleFavorite(favs, id);
    setFavs(next);
    writeFavorites(next);
  }

  const rows = useMemo(() => {
    // Search always covers the whole vault (UI.md §5.8), the folder filter applies without a query.
    let list: VaultEntry[];
    if (query.trim() !== '') list = vault.search(query);
    else if (filter.kind === 'folder') list = vault.entriesIn(filter.id, true);
    else if (filter.kind === 'recent') list = all.filter((e) => e.updatedAt >= Date.now() - RECENT_MS);
    else if (filter.kind === 'codes') list = []; // CodesView shows them
    else if (filter.kind === 'trash') list = []; // TrashView shows it: a trashed entry is not a row to copy, edit or move
    else if (filter.kind === 'fav') list = all.filter((e) => favs.has(e.id));
    else if (filter.kind === 'weak' || filter.kind === 'reused') { const ids = new Set(health[filter.kind]); list = all.filter((e) => ids.has(e.id)); }
    else list = all;
    const key = narrow ? 'title' : sort.key;
    const dir = narrow ? 1 : sort.dir;
    return [...list].sort((a, b) => dir * (key === 'updatedAt' || key === 'createdAt' ? a[key] - b[key] : collator.compare(a[key], b[key])));  }, [vault, all, query, filter, sort, narrow, favs, health]);

  const selected = rows.find((e) => e.id === selectedId) ?? null;
  const pageEntry = narrow && pageId ? (vault.find(pageId) ?? null) : null;
  const picked = rows.filter((e) => sel.has(e.id));
  const marked = picked.length > 0 ? picked : selected ? [selected] : [];
  const markedIds = new Set(marked.map((e) => e.id));
  const current = pageEntry ?? selected;
  const targets = (e: VaultEntry) => (marked.length > 1 && markedIds.has(e.id) ? marked : [e]);
  // A click anywhere else drops the row selection. Both ends of the press count: a column or panel resize may end over an empty spot.
  useEffect(() => {
    if (narrow) return;
    let down: EventTarget | null = null;
    const press = (ev: Event) => { down = ev.target; };
    const release = (ev: Event) => {
      const keep = [down, ev.target].some((t) => t instanceof Element && t.closest(KEEPS_SELECTION));
      down = null;
      if (!keep) { setSelectedId(null); setSel(new Set()); }
    };
    document.addEventListener('pointerdown', press);
    document.addEventListener('click', release);
    return () => { document.removeEventListener('pointerdown', press); document.removeEventListener('click', release); };
  }, [narrow]);
  useEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    gridRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
  });

  function focusRow(id: string) {
    setSel(new Set());
    anchor.current = id;
    setSelectedId(id);
    queueMicrotask(() => gridRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus());
  }
  /** Shift+click / Shift+arrows: everything between the anchor and `id`. */
  function rangeTo(id: string) {
    const a = rows.findIndex((e) => e.id === (anchor.current ?? selectedId));
    const b = rows.findIndex((e) => e.id === id);
    const [from, to] = a < 0 ? [b, b] : [Math.min(a, b), Math.max(a, b)];
    setSel(new Set(rows.slice(from, to + 1).map((e) => e.id)));
    setSelectedId(id);
    queueMicrotask(() => gridRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus());
  }
  function rowClick(e: VaultEntry, ev: ReactMouseEvent) {
    modDown.current = false;
    if (narrow) return openEntry(e.id);
    if (ev.shiftKey) return rangeTo(e.id);
    if (ev.ctrlKey || ev.metaKey) {
      const next = new Set(markedIds);
      if (!next.delete(e.id)) next.add(e.id);
      anchor.current = e.id;
      setSel(next);
    } else {
      anchor.current = e.id;
      setSel(new Set());
    }
    setSelectedId(e.id);
  }
  function openEntry(id: string) {
    setSelectedId(id);
    if (narrow) window.location.hash = `#/vault/${id}`;
    else detailRef.current?.focus();
  }
  function openSite(e: VaultEntry | null) {
    const href = e && safeUrl(e.url);
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
  }
  function lock(signOut = false) {
    clip.wipe();
    if (window.location.hash !== '') history.replaceState(null, '', window.location.pathname + window.location.search);
    if (signOut && onSignOut) onSignOut(); else onLock();
  }
  function pick(f: Filter) {
    setFilter(f);
    setQuery('');
    setDrawer(false);
  }

  // ---- editor / generator ----
  const folderOptions: FolderOption[] = folders.map((n) => ({ id: n.folder.id, name: n.folder.name, depth: n.depth - 1 }));
  const afterClose = useRef<(() => void) | null>(null);
  useEffect(() => {
    // Focus returns to the row (or whatever opened the dialog) once the dialog is gone.
    if (dialog !== null) return;
    const f = afterClose.current;
    afterClose.current = null;
    f?.();
  }, [dialog]);

  function openDialog(d: DialogState) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    afterClose.current = () => opener.current?.focus();
    setDialog(d);
  }
  const fileOp = (op: () => Promise<void>) => void op().catch(() => setNotice(strings.noVaultFile));
  async function persist() {
    setRev((r) => r + 1);
    try {
      await onSaved?.();
      setNotice(null);
    } catch {
      setNotice(file ? strings.noVaultFile : strings.noIndexedDb); // the edit stays in memory; the copy in the browser could not be written
    }
  }
  function saveEntry(existing: VaultEntry | null, draft: EntryDraft) {
    const saved = existing ? vault.update({ ...existing, ...draft }) : vault.add(draft);
    if (filter.kind === 'trash' || filter.kind === 'codes') setFilter({ kind: 'all' });
    setSelectedId(saved.id);
    afterClose.current = () => focusRow(saved.id);
    setDialog(null);
    void persist();
  }
  function deleteEntries(es: VaultEntry[], forever: boolean) {
    for (const e of es) (forever ? vault.delete(e.id) : vault.trash(e.id));
    setSelectedId(null);
    setSel(new Set());
    afterClose.current = () => gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    setDialog(null);
    void persist();
  }
  const askDelete = (t: VaultEntry[]) =>
    t.length > 1 ? openDialog({ kind: 'deleteMany', entries: t }) : t[0] && openDialog({ kind: 'delete', entry: t[0] });
  function toggleCode(e: VaultEntry, code: string) {
    vault.update({ ...e, backupCodes: toggleBackupCode(e.backupCodes, code) });
    void persist();
  }
  function duplicate(e: VaultEntry) {
    const copy = vault.add({ title: e.title + strings.copySuffix, username: e.username, password: e.password, url: e.url, folderId: e.folderId, notes: e.notes, totp: e.totp, backupCodes: e.backupCodes });
    setSel(new Set());
    anchor.current = copy.id;
    setSelectedId(copy.id);
    pendingFocus.current = copy.id;
    void persist();
  }
  function moveTo(es: VaultEntry[], folderId: string) {
    for (const e of es) if (e.folderId !== folderId) vault.update({ ...e, folderId });
    setDialog(null);
    void persist();
  }

  // ---- groups ----
  const curFolder = filter.kind === 'folder' ? folders.find((n) => n.folder.id === filter.id) : undefined;
  function addGroup(parent: FolderNode | undefined = curFolder) {
    openDialog({ kind: 'groupName', id: null, parentId: parent?.folder.id ?? '', parentName: parent?.folder.name ?? '', initial: '' });
  }
  const renameGroup = (n: FolderNode) =>
    openDialog({ kind: 'groupName', id: n.folder.id, parentId: '', parentName: '', initial: n.folder.name });
  /** Throws when the vault refuses (nesting); the dialog shows it and stays open. */
  function saveGroup(d: { id: string | null; parentId: string }, name: string) {
    if (d.id === null) {
      const f = vault.addFolder(name, d.parentId);
      setFilter({ kind: 'folder', id: f.id, name: f.name });
    } else {
      const f = vault.renameFolder(d.id, name);
      setFilter((cur) => (cur.kind === 'folder' && cur.id === f.id ? { ...cur, name: f.name } : cur));
    }
    setDialog(null);
    void persist();
  }
  /** parentId '' = top level. Core refuses a cycle or nesting deeper than the limit: the tree stays as it was. */
  function moveGroup(id: string, parentId: string) {
    setDialog(null);
    if (id === parentId || folders.find((n) => n.folder.id === id)?.folder.parentId === parentId) return;
    try {
      vault.moveFolder(id, parentId);
    } catch {
      setNotice(strings.moveGroupDenied);
      return;
    }
    void persist();
  }
  function deleteGroup(n: FolderNode) {
    vault.deleteFolder(n.folder.id); // entries and subgroups move up to the parent (core, tombstone)
    setFilter((cur) => (cur.kind === 'folder' && cur.id === n.folder.id ? { kind: 'all' } : cur));
    setDialog(null);
    void persist();
  }
  function setCollapsedId(id: string, on: boolean) {
    const next = new Set(collapsed);
    if (on) next.add(id); else next.delete(id);
    setCollapsed(next);
    writeCollapsed(next);
  }
  const shownFolders = useMemo(() => {
    if (narrow) return folders;
    const out: FolderNode[] = [];
    const walk = (nodes: FolderNode[]) => nodes.forEach((n) => { out.push(n); if (!collapsed.has(n.folder.id)) walk(n.children); });
    walk(vault.folderTree);
    return out;
  }, [vault, rev, revision, collapsed, narrow, folders]);
  function onTreeKey(ev: ReactKeyboardEvent) {
    const items = [...ev.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => (ev.preventDefault(), items[Math.max(0, Math.min(items.length - 1, to))]?.focus());
    if (ev.key === 'ArrowDown') go(at + 1);
    else if (ev.key === 'ArrowUp') go(at - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(items.length - 1);
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      const fid = (document.activeElement as HTMLElement | null)?.dataset.fid;
      const n = folders.find((f) => f.folder.id === fid);
      if (!n) return;
      ev.preventDefault();
      const focusFid = (id: string) => ev.currentTarget.querySelector<HTMLElement>(`[data-fid="${CSS.escape(id)}"]`)?.focus();
      const open = n.children.length > 0 && !collapsed.has(n.folder.id);
      if (ev.key === 'ArrowLeft') {
        if (open) setCollapsedId(n.folder.id, true);
        else { const parent = folders.find((p) => p.children.some((c) => c.folder.id === n.folder.id)); if (parent) focusFid(parent.folder.id); }
      } else if (n.children.length > 0) {
        if (!open) setCollapsedId(n.folder.id, false);
        else focusFid(n.children[0]!.folder.id);
      }
    }
    else if (ev.key === 'F2') {
      const n = folders.find((f) => f.folder.id === (document.activeElement as HTMLElement | null)?.dataset.fid);
      if (n) (ev.preventDefault(), renameGroup(n));
    }
    else if (ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey)) {
      const el = document.activeElement as HTMLElement | null;
      const fid = el?.dataset.fid;
      if (!el || !fid) return;
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      openGroupMenu({ kind: 'folder', id: fid, name: folders.find((f) => f.folder.id === fid)?.folder.name ?? '' }, r.left + 16, r.bottom);
    }
  }

  // ---- row actions: shared by the Edit menu and the row's context menu ----
  const entryItems = (e: VaultEntry | null, many: VaultEntry[]): MenuItem[] => [
    { id: 'editEntry', sep: true, accelLabel: 'Ctrl+E', label: `${strings.editEntry}…`, onSelect: () => e && openDialog({ kind: 'editor', entry: e }), disabled: !e, keys: 'Ctrl+E' },
    { id: 'deleteEntry', accelLabel: 'Delete', label: strings.deleteEntry, onSelect: () => askDelete(many), disabled: many.length === 0, keys: 'Del' },
    { id: 'duplicateEntry', accel: 'Ctrl+K', label: strings.duplicateEntry, onSelect: () => e && duplicate(e), disabled: !e, keys: 'Alt+K' },
    { id: 'toggleFav', label: e && favs.has(e.id) ? strings.favRemove : strings.favAdd, onSelect: () => e && toggleFav(e.id), disabled: !e },
    { id: 'moveEntry', label: strings.moveTo, onSelect: () => many.length > 0 && openDialog({ kind: 'move', entries: many }), disabled: many.length === 0 },
    { id: 'copyLogin', sep: true, accel: 'Ctrl+B', label: strings.copyLogin, onSelect: () => e && void clip.copyLogin(e.username), disabled: !e, keys: 'Ctrl+B' },
    { id: 'copyPassword', accelLabel: 'Ctrl+C', label: strings.copyPassword, onSelect: () => e && void clip.copyPassword(e.password), disabled: !e, keys: 'Ctrl+C' },
    { id: 'copyUrl', accel: 'Ctrl+Shift+U', label: strings.copyUrl, onSelect: () => e && void clip.copyUrl(e.url), disabled: !e?.url, keys: 'Ctrl+Shift+U' },
    { id: 'openSite', accel: 'Ctrl+U', label: strings.openSite, onSelect: () => openSite(e), disabled: !(e && safeUrl(e.url)), keys: 'Ctrl+U' },
  ];
  // Right-click on a group (or the empty list / tree): quick «add entry here» and «add group here», plus the group's own actions.
  // A new entry lands in the picked group: the editor takes its default folder from the filter, which pick() sets first.
  const groupItems = (n: FolderNode | undefined): MenuItem[] => [
    { label: `${strings.addEntry}…`, onSelect: () => openDialog({ kind: 'editor', entry: null }) },
    { label: n ? strings.addSubgroup : strings.addGroup, onSelect: () => addGroup(n) },
    ...(n ? [
      { label: strings.editGroup, onSelect: () => renameGroup(n) },
      { label: strings.moveGroup, onSelect: () => openDialog({ kind: 'groupMove', node: n }) },
      { label: strings.deleteGroup, onSelect: () => openDialog({ kind: 'groupDelete', node: n }) },
    ] : []),
  ];
  function openGroupMenu(f: Filter, x: number, y: number) {
    const n = f.kind === 'folder' ? folders.find((g) => g.folder.id === f.id) : undefined;
    if (f.kind === 'folder') pick(f);
    setPopup({ x, y, label: n ? strings.groupMenu : strings.listMenu, items: groupItems(n) });
  }
  function openRowMenu(e: VaultEntry, x: number, y: number) {
    if (!markedIds.has(e.id)) { setSel(new Set()); anchor.current = e.id; }
    setSelectedId(e.id);
    setPopup({ x, y, label: strings.rowMenu, items: entryItems(e, targets(e)) });
  }

  // ---- details panel height ----
  const maxDetail = () => Math.max(MIN_DETAIL, Math.floor((kpMain.current?.getBoundingClientRect().height || window.innerHeight) / 2));
  const [maxH, setMaxH] = useState(maxDetail);
  useLayoutEffect(() => {
    const on = () => setMaxH(maxDetail());
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [details, narrow]); // eslint-disable-line react-hooks/exhaustive-deps -- maxDetail only reads a ref
  function setHeight(n: number) {
    const h = Math.round(Math.max(MIN_DETAIL, Math.min(maxDetail(), n)));
    setDetailH(h);
    writeHeight(h);
  }
  function startDrag(ev: ReactPointerEvent) {
    ev.preventDefault();
    const bottom = kpMain.current?.getBoundingClientRect().bottom ?? 0;
    const move = (e: PointerEvent) => setHeight(bottom - e.clientY);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  function onSepKey(ev: ReactKeyboardEvent) {
    const to = ev.key === 'ArrowUp' ? detailH + 16 : ev.key === 'ArrowDown' ? detailH - 16 : ev.key === 'Home' ? MIN_DETAIL : ev.key === 'End' ? maxDetail() : null;
    if (to !== null) (ev.preventDefault(), setHeight(to));
  }

  function onRootKey(ev: ReactKeyboardEvent) {
    const mod = ev.ctrlKey || ev.metaKey;
    const inField = ev.target instanceof HTMLInputElement;
    if (ev.altKey && ev.code === 'KeyL') return void (ev.preventDefault(), lock());
    if (!narrow && ev.altKey && ev.code === 'KeyM') return void (ev.preventDefault(), document.querySelector<HTMLElement>('[role=menubar] > button[tabindex="0"]')?.focus());
    if (!narrow && ev.altKey && ev.code === 'KeyR' && sync) return void (ev.preventDefault(), sync.retry());
    if (!narrow && ev.altKey && ev.shiftKey && ev.code === 'KeyN') return void (ev.preventDefault(), addGroup());
    if (mod && ev.shiftKey && ev.code === 'KeyU' && current?.url) return void (ev.preventDefault(), void clip.copyUrl(current.url));
    if (!narrow && ev.altKey && ev.code === 'KeyK' && current) return void (ev.preventDefault(), duplicate(current));
    if (ev.altKey && ev.code === 'KeyN') return void (ev.preventDefault(), openDialog({ kind: 'editor', entry: null }));
    if (mod && ev.code === 'KeyG') return void (ev.preventDefault(), openDialog({ kind: 'generator' }));
    if (mod && ev.code === 'KeyE' && current) return void (ev.preventDefault(), openDialog({ kind: 'editor', entry: current }));
    if ((mod && ev.code === 'KeyF') || (ev.key === '/' && !inField && !mod)) {
      ev.preventDefault();
      return searchRef.current?.focus();
    }
    if (mod && ev.code === 'KeyU' && current) return void (ev.preventDefault(), openSite(current));
    if (mod && !inField && !hasSelection() && current) {
      if (ev.code === 'KeyB') return void (ev.preventDefault(), void clip.copyLogin(current.username));
      if (ev.code === 'KeyC') return void (ev.preventDefault(), void clip.copyPassword(current.password));
    }
    if (ev.key === 'Escape') {
      if (query !== '') setQuery('');
      else if (sel.size > 0) setSel(new Set());
      else if (drawer) setDrawer(false);
      else if (pageEntry) history.back();
    }
  }

  function onGridKey(ev: ReactKeyboardEvent) {
    const i = rows.findIndex((e) => e.id === (ev.target as HTMLElement).dataset.id);
    const go = (n: number) => rows[n] && (ev.preventDefault(), ev.shiftKey && !narrow ? rangeTo(rows[n].id) : focusRow(rows[n].id));
    if (ev.key === 'ArrowDown') go(Math.min(i + 1, rows.length - 1));
    else if (ev.key === 'ArrowUp') go(Math.max(i - 1, 0));
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(rows.length - 1);
    else if (!narrow && (ev.ctrlKey || ev.metaKey) && ev.code === 'KeyA') (ev.preventDefault(), setSel(new Set(rows.map((e) => e.id))));
    else if (!narrow && i >= 0 && (ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey))) {
      ev.preventDefault();
      const r = (ev.target as HTMLElement).getBoundingClientRect();
      openRowMenu(rows[i], r.left + 16, r.bottom);
    }
    else if (ev.key === 'Delete' && i >= 0) (ev.preventDefault(), askDelete(targets(rows[i])));
    else if (ev.key === 'Enter' && i >= 0) {
      ev.preventDefault();
      if (!narrow && !details) openDialog({ kind: 'editor', entry: rows[i] }); // no panel to focus: open the editor
      else openEntry(rows[i].id);
    }
    else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key !== ' ' && ev.key !== '/') searchRef.current?.focus();
  }

  const title = query.trim() !== '' ? strings.searchLabel : filter.kind === 'trash' ? strings.trashTitle : filter.kind === 'codes' ? strings.codesTitle : filter.kind === 'folder' ? filter.name : filter.kind === 'recent' ? strings.recentTitle : filter.kind === 'fav' ? strings.favoritesTitle : filter.kind === 'weak' ? strings.healthWeakTitle : filter.kind === 'reused' ? strings.healthReusedTitle : strings.allEntries;
  const sortBtn = (key: SortKey, label: string, cls?: string, colKey?: OptCol) => (
    <div role="columnheader" className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} data-col={colKey ?? key}
      {...(colKey && !narrow ? { draggable: true, onDragStart: () => { dragCol.current = colKey; }, onDragOver: (ev: ReactDragEvent) => dragCol.current && ev.preventDefault(), onDrop: () => dropCol(colKey) } : {})}>
      <button type="button" onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 1 ? -1 : 1 })}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
      {!narrow && <span className="rsz" aria-hidden="true" onMouseDown={(ev) => startResize(ev, colKey ?? key)} />}
    </div>
  );

  const shownCols = order.filter((k) => cols.includes(k)).map((k) => OPT_COLS.find((c) => c.key === k)!);
  // A width the user dragged is a ceiling, not a fixed track: in a narrow window it gives way before Название collapses.
  const wOr = (k: string, d: string) => (widths[k] ? `minmax(min(60px, ${widths[k]}px), ${widths[k]}px)` : d);
  const gridStyle = { '--kcols': [wOr('title', 'minmax(140px, 1.3fr)'), wOr('username', 'minmax(90px, 1.2fr)'), ...shownCols.map((c) => wOr(c.key, c.width))].join(' ') } as CSSProperties;
  function startResize(ev: ReactMouseEvent, key: string) {
    ev.preventDefault();
    ev.stopPropagation();
    const x0 = ev.clientX;
    const w0 = widths[key] ?? ((ev.currentTarget as HTMLElement).parentElement?.getBoundingClientRect().width || 100);
    const move = (m: MouseEvent) => setWidths((o) => ({ ...o, [key]: Math.max(MIN_COL, Math.round(w0 + m.clientX - x0)) }));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setWidths((o) => { store(WIDTHS_KEY, o); return o; });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
  function dropCol(target: OptCol) {
    const from = dragCol.current;
    dragCol.current = null;
    if (!from || from === target) return;
    const next = order.filter((k) => k !== from);
    next.splice(next.indexOf(target), 0, from);
    setOrder(next);
    store(ORDER_KEY, next);
  }
  function resetCols() {
    setCols(DEFAULT_COLS); setOrder(ALL_KEYS); setWidths({});
    writeCols(DEFAULT_COLS); store(ORDER_KEY, ALL_KEYS); store(WIDTHS_KEY, {});
  }
  function dropOnGroup(fid: string) {
    const ids = dragIds.current;
    const group = dragFid.current;
    dragIds.current = null;
    dragFid.current = null;
    setDropFid(null);
    if (group !== null) return moveGroup(group, fid);
    const es = ids ? all.filter((e) => ids.includes(e.id)) : [];
    if (es.some((e) => e.folderId !== fid)) moveTo(es, fid); // same group = no-op
  }
  const copyOn = (copy: () => Promise<unknown>) => (ev: { stopPropagation: () => void }) => (ev.stopPropagation(), void copy());
  const date = (t: number) => new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  function optCell(e: VaultEntry, c: OptCol) {
    // The password column is always the mask: the secret never reaches the table DOM.
    if (c === 'password') return <div role="gridcell" className="c secret" onDoubleClick={copyOn(async () => { await clip.copyPassword(e.password); })}>{MASK}</div>;
    if (c === 'url') return <div role="gridcell" className="c url" title={e.url} onDoubleClick={copyOn(() => clip.copyUrl(e.url))}>{e.url.replace(/^https?:\/\//i, '')}</div>;
    const text = c === 'notes' ? firstLine(e.notes) : date(e[c]);
    return <div role="gridcell" className={c === 'notes' ? 'c notes-c' : 'c'}>{text}</div>;
  }

  const keyedRow = (e: VaultEntry) => (
    <div key={e.id} role="row" className="row" data-id={e.id} aria-selected={e.id === selected?.id}
      tabIndex={e.id === (selected?.id ?? rows[0]?.id) ? 0 : -1}
      onClick={() => (narrow ? openEntry(e.id) : setSelectedId(e.id))} onDoubleClick={() => openEntry(e.id)}>
      <div role="gridcell" className="c name">
        <span className="tile" aria-hidden="true">{(e.title || '?').slice(0, 1).toUpperCase()}</span>
        <span className="t"><span>{e.title || strings.untitled}</span><small>{e.username}</small></span>
      </div>
      <div role="gridcell" className="c wide">{e.username}</div>
      <div role="gridcell" className="c wide">{e.url}</div>
      <div role="gridcell" className="c wide">{new Date(e.updatedAt).toLocaleDateString('ru-RU')}</div>
      {narrow && (
        <div role="gridcell" className="c">
          <button type="button" className="icon" tabIndex={-1} aria-label={`${strings.copyPassword}: ${e.title}`}
            onClick={(ev) => (ev.stopPropagation(), void clip.copyPassword(e.password))}><Icon name="key" size={18} /></button>
        </div>
      )}
    </div>
  );

  let body;
  if (inTrash) {
    body = (
      <TrashView entries={trash}
        onRestore={(e) => { vault.restore(e.id); void persist(); }}
        onDelete={(e) => { vault.delete(e.id); void persist(); }}
        onEmpty={() => { vault.emptyTrash(); void persist(); }} />
    );
  } else if (inCodes) {
    body = (
      <CodesView entries={coded} onCopy={(code) => void clip.copyTotp(code)} onAdd={() => openDialog({ kind: 'otpAdd' })}
        onOpen={(e) => { if (narrow) openEntry(e.id); else { setFilter({ kind: 'all' }); setSel(new Set()); setSelectedId(e.id); pendingFocus.current = e.id; } }} />
    );
  } else if (rows.length === 0) {
    const searching = query.trim() !== '';
    body = (
      <div className="empty-state">
        <h2>
          {searching ? strings.noResultsTitle(query.trim()) : all.length === 0 ? strings.emptyVaultTitle
            : filter.kind === 'folder' ? strings.emptyFolderTitle(filter.name)
            : filter.kind === 'recent' ? strings.emptyRecent : filter.kind === 'fav' ? strings.emptyFavorites : filter.kind === 'weak' ? strings.emptyWeak : filter.kind === 'reused' ? strings.emptyReused : strings.emptyVaultTitle}
        </h2>
        <p>{searching ? strings.noResultsText : all.length === 0 ? strings.emptyVaultText : ''}</p>
        {searching && <button type="button" onClick={() => setQuery('')}>{strings.clearSearch}</button>}
        {!searching && (filter.kind === 'all' || filter.kind === 'folder') && (
          <button type="button" className="primary" onClick={() => openDialog({ kind: 'editor', entry: null })}>
            {filter.kind === 'folder' && all.length > 0 ? strings.newEntryInFolder : strings.newEntry}
          </button>
        )}
      </div>
    );
  } else if (narrow) {
    const groups: [string, VaultEntry[]][] = [];
    for (const e of rows) {
      const l = (e.title || '#').slice(0, 1).toUpperCase();
      if (groups.at(-1)?.[0] === l) groups.at(-1)![1].push(e);
      else groups.push([l, [e]]);
    }
    body = (
      <div role="grid" aria-label={strings.entriesLabel} ref={gridRef} onKeyDown={onGridKey}>
        {groups.map(([l, es]) => (
          <div key={l} role="rowgroup" aria-label={l}>
            <div className="letter" aria-hidden="true">{l}</div>
            {es.map(keyedRow)}
          </div>
        ))}
      </div>
    );
  } else {
    body = (
      <div role="grid" aria-label={strings.entriesLabel} aria-multiselectable="true" aria-rowcount={rows.length} ref={gridRef} onKeyDown={onGridKey} className="kgrid" style={gridStyle}>
        <div role="row" className="krow khead">
          {sortBtn('title', strings.colTitle)}{sortBtn('username', strings.colLogin)}
          {shownCols.map((c) => c.sort ? <Fragment key={c.key}>{sortBtn(c.sort, c.label, undefined, c.key)}</Fragment>
            : <div key={c.key} role="columnheader" data-col={c.key} draggable onDragStart={() => { dragCol.current = c.key; }}
              onDragOver={(ev) => dragCol.current && ev.preventDefault()} onDrop={() => dropCol(c.key)}>
              {c.label}<span className="rsz" aria-hidden="true" onMouseDown={(ev) => startResize(ev, c.key)} /></div>)}
        </div>
        {rows.map((e) => (
          <div key={e.id} role="row" className="krow" data-id={e.id} aria-selected={markedIds.has(e.id)}
            tabIndex={e.id === (selected?.id ?? rows[0]?.id) ? 0 : -1}
            onMouseDown={(ev) => { modDown.current = ev.ctrlKey || ev.metaKey || ev.shiftKey; }}
            draggable
            onDragStart={(ev) => { dragIds.current = targets(e).map((t) => t.id); ev.dataTransfer?.setData('text/plain', ''); }}
            onDragEnd={() => { dragIds.current = null; setDropFid(null); }}
            onFocus={() => { if (!modDown.current) setSelectedId(e.id); }} onClick={(ev) => rowClick(e, ev)} onDoubleClick={() => void clip.copyPassword(e.password)}
            onContextMenu={(ev) => (ev.preventDefault(), openRowMenu(e, ev.clientX, ev.clientY))}>
            <div role="gridcell" className="c title"><Avatar className="av" id={e.id} title={e.title} icon={e.icon} /><span className="tt">{e.title || strings.untitled}</span>{favs.has(e.id) && <span className="fav-mark" aria-label={strings.favoritesItem}><Icon name="star" size={13} filled /></span>}</div>
            <div role="gridcell" className="c" onDoubleClick={copyOn(() => clip.copyLogin(e.username))}>{e.username}</div>
            {shownCols.map((c) => <Fragment key={c.key}>{optCell(e, c.key)}</Fragment>)}
          </div>
        ))}
      </div>
    );
  }

  const navItem = (label: string, count: number, active: boolean, f: Filter, depth = 0, fid?: string, kids = 0, icon?: IconName,
    target = fid ?? (f.kind === 'all' ? '' : undefined)) => ( // drop target: a group, or «Все записи» = top level / no group
    <div className="nav-row" role={narrow ? undefined : 'none'}>
      {!narrow && fid !== undefined && (kids > 0 ? (
        <button type="button" className="twisty" tabIndex={-1} aria-hidden="true" style={{ marginLeft: 8 + depth * 16 }}
          title={collapsed.has(fid) ? strings.expandGroup : strings.collapseGroup} onClick={() => setCollapsedId(fid, !collapsed.has(fid))}>
          {collapsed.has(fid) ? '▸' : '▾'}
        </button>
      ) : <span className="twisty" style={{ marginLeft: 8 + depth * 16 }} />)}
    <button type="button" className="nav-item" style={{ paddingLeft: fid !== undefined && !narrow ? 4 : 8 + depth * 16 }} aria-current={active ? 'true' : undefined}
      {...(narrow ? {} : { role: 'treeitem', 'aria-level': depth + 1, 'aria-selected': active, tabIndex: active ? 0 : -1, 'data-fid': fid, ...(kids > 0 && { 'aria-expanded': !collapsed.has(fid!) }) })}
      {...(!narrow && target !== undefined ? {
        onDragOver: (ev: ReactDragEvent) => { if (dragIds.current || dragFid.current !== null) { ev.preventDefault(); setDropFid(target); } },
        onDragLeave: () => setDropFid((d) => (d === target ? null : d)),
        onDrop: (ev: ReactDragEvent) => { ev.preventDefault(); dropOnGroup(target); },
      } : {})}
      {...(!narrow && fid !== undefined ? {
        draggable: true,
        onDragStart: (ev: ReactDragEvent) => { dragFid.current = fid; ev.dataTransfer?.setData('text/plain', ''); },
        onDragEnd: () => { dragFid.current = null; setDropFid(null); },
      } : {})}
      {...(dropFid === target && target !== undefined ? { 'data-drop': 'true' } : {})}
      onClick={() => { pick(f); if (f.kind === 'recent') setSort({ key: 'updatedAt', dir: -1 }); }}
      onContextMenu={narrow ? undefined : (ev: ReactMouseEvent) => { ev.preventDefault(); openGroupMenu(f, ev.clientX, ev.clientY); }}>
      {!narrow && <Icon name={icon ?? (fid === undefined ? 'all' : 'folder')} size={17} />}
      <span className="lbl">{label}</span><span className="n">{count}</span>
    </button>
    </div>
  );

  const sidebar = (
    <nav className="sidebar" aria-label={strings.navFolders} data-open={drawer}>
      {!narrow && (
        <section className="vault-card" aria-label={strings.vaultHeading}>
          <h2>{strings.myVault}</h2>
          <p className="vc-count"><b>{all.length}</b> <span>{strings.entriesCount(all.length).replace(/^\d+\s*/, '')}</span></p>
          {all.length > 0 && (
            <div className="vc-health">
              <p className="vc-row"><span>{strings.healthLabel}</span><span className="num">{health.score}%</span></p>
              <div className="vc-meter" role="meter" aria-label={strings.healthLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={health.score}><i style={{ width: `${health.score}%` }} /></div>
              <div className="vc-chips">
                {(['weak', 'reused'] as const).map((k) => (
                  <button key={k} type="button" className="hchip" aria-pressed={filter.kind === k} disabled={health[k].length === 0 && filter.kind !== k}
                    onClick={() => pick(filter.kind === k ? { kind: 'all' } : { kind: k })}>
                    {k === 'weak' ? strings.healthWeak : strings.healthReused} · {health[k].length}
                  </button>
                ))}
                {(filter.kind === 'weak' || filter.kind === 'reused') && <button type="button" className="hchip hclear" aria-label={strings.healthClear} title={strings.healthClear} onClick={() => pick({ kind: 'all' })}><Icon name="close" size={12} /></button>}
              </div>
            </div>
          )}
        </section>
      )}
      <div role={narrow ? undefined : 'tree'} aria-label={narrow ? undefined : strings.navFolders} onKeyDown={narrow ? undefined : onTreeKey}
        onContextMenu={narrow ? undefined : (ev) => { if (ev.defaultPrevented) return; ev.preventDefault(); openGroupMenu({ kind: 'all' }, ev.clientX, ev.clientY); }}>
        {navItem(strings.allEntries, all.length, filter.kind === 'all', { kind: 'all' })}
        {navItem(strings.recentItem, all.filter((e) => e.updatedAt >= Date.now() - RECENT_MS).length, filter.kind === 'recent', { kind: 'recent' }, 0, undefined, 0, 'clock')}
        {navItem(strings.favoritesItem, favCount, filter.kind === 'fav', { kind: 'fav' }, 0, undefined, 0, 'star')}
        {navItem(strings.codesTitle, coded.length, filter.kind === 'codes', { kind: 'codes' }, 0, undefined, 0, 'code')}
        {shownFolders.map((n) =>
          <Fragment key={n.folder.id}>{navItem(n.folder.name, n.totalEntryCount, filter.kind === 'folder' && filter.id === n.folder.id,
            { kind: 'folder', id: n.folder.id, name: n.folder.name }, n.depth - 1, n.folder.id, n.children.length)}</Fragment>)}
        {navItem(strings.trashTitle, trash.length, filter.kind === 'trash', { kind: 'trash' }, 0, undefined, 0, 'trash')}
      </div>
      {narrow && (
        <div className="drawer-acts">
          <button type="button" aria-keyshortcuts="Control+G" onClick={() => (setDrawer(false), openDialog({ kind: 'generator' }))}>{strings.generatorTitle}</button>
          <a className="btn" href="#/settings" onClick={() => setDrawer(false)}>{strings.settings}</a>
          {transfer && <>
          <button type="button" onClick={() => (setDrawer(false), openDialog({ kind: 'import' }))}>{strings.importCsv}…</button>
          <button type="button" onClick={() => (setDrawer(false), openDialog({ kind: 'exportCsv' }))}>{strings.exportCsv}…</button>
          <button type="button" onClick={() => downloadSanduq(transfer)}>{strings.exportSanduq}</button>
          </>}
          {onSignOut && <button type="button" title={strings.signOutHint} onClick={() => lock(true)}>{strings.signOut}</button>}
        </div>
      )}
    </nav>
  );

  const detail = current && (
    <Detail key={current.id} entry={current} path={current.folderId ? vault.pathOf(current.folderId).map((f) => f.name).join(' › ') : ''}
      clip={clip} fav={favs.has(current.id)} onToggleFav={() => toggleFav(current.id)} onOpenSite={() => openSite(current)} onEdit={() => openDialog({ kind: 'editor', entry: current })} onBack={pageEntry ? () => history.back() : undefined} />
  );

  const shell = isDesktopShell();
  const themeCtx = useContext(ThemeContext);
  const menus: MenuDef[] = [
    { label: strings.menuFile, items: [
      { id: 'sync', accel: 'Ctrl+Shift+S', label: strings.syncNow, onSelect: () => sync?.retry(), disabled: !sync, keys: 'Alt+R' },
      ...(file ? [
        { id: 'openFile', sep: true, label: `${strings.openFile}…`, onSelect: () => fileOp(file.open) },
        { id: 'saveAs', label: `${strings.saveAs}…`, onSelect: () => fileOp(file.saveAs) },
      ] : []),
      ...(transfer ? [
        { id: 'importCsv', sep: true, label: `${strings.importCsv}…`, onSelect: () => openDialog({ kind: 'import' }) },
        { id: 'exportCsv', label: `${strings.exportCsv}…`, onSelect: () => openDialog({ kind: 'exportCsv' }) },
        { id: 'exportSanduq', label: strings.exportSanduq, onSelect: () => downloadSanduq(transfer) },
      ] : []),
      { id: 'lock', sep: true, accel: 'Ctrl+L', label: strings.lock, onSelect: () => lock(), keys: 'Alt+L' },
      { id: 'exit', sep: true, nativeOnly: true, label: strings.exitItem, onSelect: () => {} },
    ] },
    { label: strings.menuGroup, items: [
      { id: 'addGroup', accel: 'Ctrl+Shift+N', label: strings.addGroup, onSelect: addGroup, keys: 'Alt+Shift+N' },
      { id: 'editGroup', accelLabel: 'F2', label: strings.editGroup, onSelect: () => curFolder && renameGroup(curFolder), disabled: !curFolder, keys: 'F2' },
      { id: 'moveGroup', label: strings.moveGroup, onSelect: () => curFolder && openDialog({ kind: 'groupMove', node: curFolder }), disabled: !curFolder },
      { id: 'deleteGroup', label: strings.deleteGroup, onSelect: () => curFolder && openDialog({ kind: 'groupDelete', node: curFolder }), disabled: !curFolder },
    ] },
    { label: strings.menuEntry, items: [
      { id: 'addEntry', accel: 'Ctrl+N', label: `${strings.addEntry}…`, onSelect: () => openDialog({ kind: 'editor', entry: null }), keys: 'Alt+N' },
      { id: 'addCode', label: `${strings.otpAdd}…`, onSelect: () => openDialog({ kind: 'otpAdd' }) },
      ...entryItems(current, marked),
    ] },
    { label: strings.menuSearch, items: [
      { id: 'find', accelLabel: 'Ctrl+F', label: strings.findEntries, onSelect: () => searchRef.current?.focus(), keys: 'Ctrl+F' },
      { id: 'allEntries', label: strings.allEntriesItem, onSelect: () => pick({ kind: 'all' }) },
      { id: 'recent', label: strings.recentItem, onSelect: () => { pick({ kind: 'recent' }); setSort({ key: 'updatedAt', dir: -1 }); } },
    ] },
    { label: strings.menuView, items: [
      { id: 'viewDetails', label: strings.detailsPanel, checked: details, onSelect: () => { writeDetails(!details); setDetails(!details); } },
      ...OPT_COLS.map((c, n) => ({
        id: `viewCol:${c.key}`, sep: n === 0, label: strings.columnItem(c.label), checked: cols.includes(c.key),
        onSelect: () => {
          const next = OPT_COLS.map((o) => o.key).filter((k) => (k === c.key ? !cols.includes(k) : cols.includes(k)));
          setCols(next);
          writeCols(next);
        },
      })),
      { id: 'viewColsReset', label: strings.colsReset, onSelect: resetCols },
      ...(shell && themeCtx ? THEMES.map((t, n) => ({ id: `theme:${t.value}`, sep: n === 0, label: `${strings.themeLabel}: ${t.label}`, checked: themeCtx.theme === t.value, onSelect: () => themeCtx.setLook({ theme: t.value }) })) : []),
      ...(shell && themeCtx ? PALETTES.map((p, n) => ({ id: `palette:${p}`, sep: n === 0, label: `${strings.paletteLabel}: ${strings.palettes[p]}`, checked: themeCtx.palette === p, onSelect: () => themeCtx.setLook({ palette: p }) })) : []),
    ] },
    { label: strings.menuTools, items: [
      { id: 'generator', accel: 'Ctrl+G', label: `${strings.generatorTitle}…`, onSelect: () => openDialog({ kind: 'generator' }), keys: 'Ctrl+G' },
      ...(shell ? [{ id: 'settings', sep: true, label: `${strings.settings}…`, keys: 'Ctrl+,', onSelect: () => { window.location.hash = '#/settings'; } }] : []),
    ] },
    { label: strings.menuHelp, items: [
      { id: 'helpShortcuts', label: strings.shortcutsItem, onSelect: () => openDialog({ kind: 'help', tab: 'shortcuts' }) },
      { id: 'helpAbout', label: strings.aboutItem, onSelect: () => openDialog({ kind: 'help', tab: 'about' }) },
    ] },
  ];

  useDesktopMenu(menus, strings.menuHelp); // Electron: the native menu replaces the page MenuBar (UI.md 5.12)
  const pageMenus = menus.map((m) => ({ ...m, items: m.items.filter((i) => !i.nativeOnly) }));

  // Electron: the page title row (App's Titlebar) hosts the menu and the search, as in docs/design/2.0/Main.dc.html.
  const titleSlot = isDesktopShell() ? document.getElementById('tb-slot') : null;
  const headerRow = (
    <>
      <button type="button" className="menu-btn" aria-expanded={drawer} aria-label={strings.menu} onClick={() => setDrawer(!drawer)}><Icon name="menu" /></button>
      <MenuBar label={strings.menuBar} menus={pageMenus} />
      <span className="grow" />
      <label className="searchbox">
        <Icon name="search" size={15} />
        <input ref={searchRef} type="search" className="search" aria-label={strings.searchLabel} placeholder={strings.searchLabel}
          autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
        {query === '' && <span className="kbd-hint" aria-hidden="true">{findKeyHint()}</span>}
        <ClearSearch value={query} onClear={() => setQuery('')} />
      </label>
    </>
  );

  return (
    <div className={narrow ? 'vault-screen' : 'vault-screen wide'} onKeyDown={onRootKey}>
      <a className="skip" href="#entries" onClick={(e) => (e.preventDefault(), gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())}>
        {strings.skipToList}
      </a>
      {!narrow && (titleSlot ? createPortal(headerRow, titleSlot) : (
        <div className="menurow">
          <span className="brand"><Logo size={30} />{strings.appName}</span>
          {headerRow}
        </div>
      ))}
      <header className="toolbar">
        {narrow && <button type="button" className="menu-btn" aria-expanded={drawer} aria-label={strings.menu} onClick={() => setDrawer(!drawer)}><Icon name="menu" /></button>}
        {narrow ? (
          <span className="search-narrow">
            <input ref={searchRef} type="search" className="search" aria-label={strings.searchLabel} placeholder={strings.searchLabel}
              autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
            <ClearSearch value={query} onClear={() => setQuery('')} />
          </span>
        ) : (
          <>
            <span className="split">
              <button type="button" className="primary" title={strings.newEntryHint} aria-keyshortcuts="Alt+N" onClick={() => openDialog({ kind: 'editor', entry: null })}><Icon name="plus" size={16} /><span>{strings.addEntry}</span></button>
            </span>
            <span className="tbg" role="group">
            <button type="button" className="ibtn" disabled={!current} aria-label={strings.editEntry} title={strings.editHint} aria-keyshortcuts="Control+E" onClick={() => current && openDialog({ kind: 'editor', entry: current })}><Icon name="edit" /></button>
            <button type="button" className="ibtn" disabled={!current} aria-label={strings.deleteEntry} title={strings.deleteEntry} onClick={() => askDelete(marked)}><Icon name="trash" /></button>
            </span>
            {current && <span className="tbg" role="group">
            <button type="button" className="ibtn lbl" aria-label={strings.copyLogin} title={strings.copyLoginHint} aria-keyshortcuts="Control+B" onClick={() => void clip.copyLogin(current.username)}><Icon name="user" size={16} /><span aria-hidden="true">{strings.fieldLogin}</span></button>
            <button type="button" className="ibtn lbl" aria-label={strings.copyPassword} title={strings.copyPasswordHint} aria-keyshortcuts="Control+C" onClick={() => void clip.copyPassword(current.password)}><Icon name="key" size={16} /><span aria-hidden="true">{strings.fieldPassword}</span></button>
            {safeUrl(current.url) && <a className="btn ibtn lbl" href={safeUrl(current.url)!} target="_blank" rel="noopener noreferrer" aria-label={strings.openSite} title={strings.openSiteHint}><Icon name="globe" size={16} /><span aria-hidden="true">{strings.openUrl}</span></a>}
            </span>}
            <span className="tbg" role="group">
            <button type="button" className="ibtn" aria-label={strings.generatorTitle} title={strings.generatorHint} aria-keyshortcuts="Control+G" onClick={() => openDialog({ kind: 'generator' })}><Icon name="dice" /></button>
            <button type="button" className="ibtn" aria-label={strings.findEntries} title={`${strings.findEntries} (Ctrl+F)`} aria-keyshortcuts="Control+F" onClick={() => searchRef.current?.focus()}><Icon name="search" /></button>
            </span>
            <span className="tbg end" role="group">
            <button type="button" className="ibtn" disabled={!sync} aria-label={strings.syncNow} title={strings.syncNow} aria-keyshortcuts="Alt+R" onClick={() => sync?.retry()}><Icon name="sync" /></button>
            <a className="ibtn" href="#/settings" aria-label={strings.settings} title={strings.settings}><Icon name="settings" /></a>
            <button type="button" className="ibtn lock" aria-label={strings.lock} title={strings.lockHint} aria-keyshortcuts="Alt+L" onClick={() => lock()}><Icon name="lock" /></button>
            {onSignOut && <button type="button" className="ibtn" aria-label={strings.signOut} title={strings.signOutHint} onClick={() => lock(true)}><Icon name="logout" /></button>}
            </span>
          </>
        )}
        {narrow && (
          <>
            <button type="button" className="primary round" aria-label={strings.newEntry} title={strings.newEntryHint} aria-keyshortcuts="Alt+N" onClick={() => openDialog({ kind: 'editor', entry: null })}><Icon name="plus" /></button>
            <button type="button" className="lock round" aria-label={strings.lock} title={strings.lockHint} aria-keyshortcuts="Alt+L" onClick={() => lock()}><Icon name="lock" /></button>
          </>
        )}
      </header>
      {sync && <SyncBanner sync={sync} />}
      {notice && <div className="banner" role="alert"><span aria-hidden="true">⚠</span><p>{notice}</p></div>}
      {pageEntry ? (
        <main className="page" aria-label={strings.entryLabel}>{detail}</main>
      ) : (
        <div className={narrow ? 'vault-body' : 'vault-body kp'}>
          {sidebar}
          {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
          {narrow ? (
            <>
              <main id="entries" className="list" aria-label={strings.entriesLabel}>
                <h1 className="list-head">{title} <span className="count">{strings.entriesCount(inTrash ? trash.length : inCodes ? coded.length : rows.length)}</span></h1>
                {body}
              </main>
              <aside className="detail" aria-label={strings.entryLabel} ref={detailRef} tabIndex={-1}>
                {detail ?? <p className="d-empty">{strings.selectEntry}</p>}
              </aside>
            </>
          ) : (
            <div className="kp-main" ref={kpMain}>
              <main id="entries" className="list" aria-label={strings.entriesLabel}
                onContextMenu={(ev) => { if (ev.defaultPrevented || (ev.target as HTMLElement).closest('[role=row]')) return; ev.preventDefault(); setPopup({ x: ev.clientX, y: ev.clientY, label: strings.listMenu, items: groupItems(curFolder).slice(0, 2) }); }}>{body}</main>
              {details && !ownList && (
                <div role="separator" aria-orientation="horizontal" className="kp-sep" tabIndex={0} aria-label={strings.resizeDetails}
                  aria-valuenow={detailH} aria-valuemin={MIN_DETAIL} aria-valuemax={maxH}
                  onPointerDown={startDrag} onKeyDown={onSepKey} />
              )}
              {details && !ownList && (
                <aside className="kp-detail" aria-label={strings.entryLabel} ref={detailRef} tabIndex={-1} style={{ height: detailH }}>
                  {current ? (
                    <DetailLine key={current.id} entry={current} clip={clip} fav={favs.has(current.id)} onToggleFav={() => toggleFav(current.id)} onToggleCode={(code) => toggleCode(current, code)}
                      path={current.folderId ? vault.pathOf(current.folderId).map((f) => f.name).join(' › ') : ''} />
                  ) : <p className="d-empty">{strings.selectEntry}</p>}
                </aside>
              )}
            </div>
          )}
        </div>
      )}
      <footer className="statusbar">
        {!narrow && <span>{strings.selectedOf(marked.length, all.length)}</span>}
        {!narrow && <span className="vsep" aria-hidden="true" />}
        <div role="status" aria-live="polite" className="msg">
          {clip.toast ? <>{clip.toast.text}{clip.toast.left !== undefined && <span aria-hidden="true">{strings.clearsIn(clip.toast.left)}</span>}</> : !narrow && strings.ready}
        </div>
        {file?.path && <span className="vault-file" title={file.path}>{file.path.split(/[\\/]/).pop()}</span>}
        {sync && <SyncStatusText sync={sync} />}
        {lockMsLeft && !(narrow && clip.toast) && <LockCountdown msLeft={lockMsLeft} />}
      </footer>
      {dialog?.kind === 'editor' && (
        <EntryEditor entry={dialog.entry} generate={generate} folders={folderOptions}
          defaultFolderId={filter.kind === 'folder' ? filter.id : ''}
          onSave={(draft) => saveEntry(dialog.entry, draft)}
          trashEmpty={trash.length === 0}
          onDelete={dialog.entry ? (forever) => deleteEntries([dialog.entry!], forever) : undefined}
          onCopyPassword={(pw) => void clip.copyPassword(pw)}
          onDirty={(d) => { if (draftDirty) draftDirty.current = d; }}
          onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteConfirm title={strings.deleteTitle(dialog.entry.title || strings.untitled)} trashEmpty={trash.length === 0}
          onDelete={(forever) => deleteEntries([dialog.entry], forever)} onNo={() => setDialog(null)} />
      )}
      {dialog?.kind === 'deleteMany' && (
        <DeleteConfirm title={strings.deleteManyTitle(dialog.entries.length)} trashEmpty={trash.length === 0}
          onDelete={(forever) => deleteEntries(dialog.entries, forever)} onNo={() => setDialog(null)} />
      )}
      {dialog?.kind === 'move' && (
        <PickDialog title={strings.moveTitle(dialog.entries.length)} onClose={() => setDialog(null)} onPick={(id) => moveTo(dialog.entries, id)}
          options={[{ key: '', label: strings.noGroup }, ...folderOptions.map((f) => ({ key: f.id, label: f.name, depth: f.depth }))]} />
      )}
      {dialog?.kind === 'groupName' && (
        <GroupNameDialog title={dialog.id === null ? strings.addGroup.replace('…', '') : strings.editGroup.replace('…', '')}
          hint={dialog.id === null ? (dialog.parentId ? strings.groupParentIn(dialog.parentName) : strings.groupAtTop) : undefined}
          initial={dialog.initial} onSubmit={(name) => saveGroup(dialog, name)} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'groupMove' && (() => {
        const own = new Set(flatten([dialog.node]).map((n) => n.folder.id)); // not into itself or a subgroup
        return (
          <PickDialog title={strings.moveGroupTitle(dialog.node.folder.name)} onClose={() => setDialog(null)} onPick={(id) => moveGroup(dialog.node.folder.id, id)}
            options={[{ key: '', label: strings.topLevel }, ...folderOptions.filter((f) => !own.has(f.id)).map((f) => ({ key: f.id, label: f.name, depth: f.depth }))]} />
        );
      })()}
      {dialog?.kind === 'groupDelete' && (
        <Confirm danger title={strings.deleteGroupTitle(dialog.node.folder.name)}
          text={strings.deleteGroupText(dialog.node.totalEntryCount, vault.pathOf(dialog.node.folder.id).slice(-2, -1)[0]?.name ?? null)}
          yes={strings.delete} onYes={() => deleteGroup(dialog.node)} onNo={() => setDialog(null)} />
      )}
      {dialog?.kind === 'help' && <HelpDialog kind={dialog.tab} onClose={() => setDialog(null)} />}
      {popup && <PopupMenu {...popup} onClose={() => setPopup(null)} />}
      {dialog?.kind === 'import' && transfer && (
        <ImportDialog vault={vault} port={transfer} onClose={() => setDialog(null)}
          onImported={() => { setDialog(null); void persist(); }} />
      )}
      {dialog?.kind === 'exportCsv' && transfer && <ExportCsvDialog vault={vault} port={transfer} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'otpAdd' && <OtpAddDialog vault={vault} onSaved={() => void persist()} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'generator' && (
        <GeneratorDialog generate={generate} onClose={() => setDialog(null)} onCopy={(pw) => void clip.copyPassword(pw)} />
      )}
    </div>
  );
}

function Detail(props: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard>; fav: boolean; onToggleFav: () => void; onOpenSite: () => void; onEdit: () => void; onBack?: () => void }) {
  const { entry: e, clip } = props;
  const [shown, setShown] = useState(false);
  const href = safeUrl(e.url);
  return (
    <div className="d">
      {props.onBack && <button type="button" onClick={props.onBack}>‹ {strings.back}</button>}
      <div className="d-head"><h2>{e.title || strings.untitled}</h2>
      <button type="button" className="starbtn" aria-pressed={props.fav} aria-label={props.fav ? strings.favRemove : strings.favAdd} title={props.fav ? strings.favRemove : strings.favAdd} onClick={props.onToggleFav}><Icon name="star" size={18} filled={props.fav} /></button></div>
      {props.path && <p className="path">{props.path}</p>}
      <div className="d-acts">
        <button type="button" className="primary" title={strings.copyPasswordHint} onClick={() => void clip.copyPassword(e.password)}>{strings.copyPassword}</button>
        <button type="button" title={strings.copyLoginHint} onClick={() => void clip.copyLogin(e.username)}>{strings.copyLogin}</button>
        <button type="button" title={strings.editHint} aria-keyshortcuts="Control+E" onClick={props.onEdit}>{strings.edit}</button>
        {href && <a className="btn" href={href} target="_blank" rel="noopener noreferrer" title={strings.openSiteHint}>{strings.openSite}</a>}
      </div>
      <dl className="fields">
        <dt>{strings.fieldLogin}</dt>
        <dd><span translate="no" spellCheck={false}>{e.username}</span>
          {e.username !== '' && <button type="button" aria-label={strings.copyField(strings.fieldLogin)} onClick={() => void clip.copyLogin(e.username)}><Icon name="copy" size={16} /></button>}</dd>
        <dt>{strings.fieldPassword}</dt>
        <dd>
          <span className="secret" translate="no" spellCheck={false} data-testid="password">{shown ? e.password : '••••••••••••'}</span>
          <button type="button" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} onClick={() => setShown(!shown)}><Icon name={shown ? 'eyeOff' : 'eye'} size={16} /></button>
          <button type="button" aria-label={strings.copyField(strings.fieldPassword)} onClick={() => void clip.copyPassword(e.password)}><Icon name="copy" size={16} /></button>
        </dd>
        {e.url !== '' && (<><dt>{strings.fieldSite}</dt><dd translate="no">{e.url}</dd></>)}
        {e.notes !== '' && (<><dt>{strings.fieldNotes}</dt><dd className="notes">{e.notes}</dd></>)}
      </dl>
      <p className="meta">{strings.changedOn(new Date(e.updatedAt))} · {strings.createdOn(new Date(e.createdAt))}</p>
    </div>
  );
}
