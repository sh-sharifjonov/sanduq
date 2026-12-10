import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { FolderNode, Vault, VaultEntry } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import { safeUrl, useClipboard } from './useClipboard';
import { Confirm, EntryEditor, GeneratorDialog, type EntryDraft, type FolderOption, type Generate } from './Editor';
import { DetailLine, MASK } from './DetailLine';
import { MenuBar, type MenuDef } from './MenuBar';
import { ExportCsvDialog, ImportDialog, downloadSanduq, type TransferPort } from './Transfer';
import { SyncBanner, SyncStatusText, type SyncView } from './SyncStatus';
import './main.css';

export type VaultView = Pick<Vault, 'entriesList' | 'search' | 'entriesIn' | 'folderTree' | 'tags' | 'pathOf' | 'find' | 'lock' | 'add' | 'update' | 'delete'>;

type Filter = { kind: 'all' } | { kind: 'folder'; id: string; name: string } | { kind: 'tag'; tag: string };
type SortKey = 'title' | 'username' | 'url' | 'notes' | 'updatedAt';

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

type DialogState = { kind: 'editor'; entry: VaultEntry | null } | { kind: 'generator' } | { kind: 'delete'; entry: VaultEntry } | { kind: 'import' } | { kind: 'exportCsv' };

export function MainScreen({ vault, onLock, onSaved, generate, sync, revision = 0, lockMsLeft, transfer }: MainScreenProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'title', dir: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [rev, setRev] = useState(0); // the vault is mutated in place: this re-reads it
  const [notice, setNotice] = useState<string | null>(null);
  const [details, setDetails] = useState(readDetails);
  const opener = useRef<HTMLElement | null>(null);
  const narrow = useNarrow();
  const pageId = useHashEntry();
  const clip = useClipboard();
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);

  const all = useMemo(() => vault.entriesList, [vault, rev, revision]);
  const folders = useMemo(() => flatten(vault.folderTree), [vault, rev, revision]);
  const tags = useMemo(() => vault.tags, [vault, rev, revision]);

  const rows = useMemo(() => {
    // Search always covers the whole vault (UI.md §5.8), the folder/tag filter applies without a query.
    let list: VaultEntry[];
    if (query.trim() !== '') list = vault.search(query);
    else if (filter.kind === 'folder') list = vault.entriesIn(filter.id, true);
    else if (filter.kind === 'tag') list = all.filter((e) => e.tags.includes(filter.tag));
    else list = all;
    const key = narrow ? 'title' : sort.key;
    const dir = narrow ? 1 : sort.dir;
    return [...list].sort((a, b) => dir * (key === 'updatedAt' ? a.updatedAt - b.updatedAt : collator.compare(a[key], b[key])));  }, [vault, all, query, filter, sort, narrow]);

  const selected = rows.find((e) => e.id === selectedId) ?? null;
  const pageEntry = narrow && pageId ? (vault.find(pageId) ?? null) : null;
  const current = pageEntry ?? selected;

  function focusRow(id: string) {
    setSelectedId(id);
    queueMicrotask(() => gridRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus());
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
  function lock() {
    clip.wipe();
    if (window.location.hash !== '') history.replaceState(null, '', window.location.pathname + window.location.search);
    onLock();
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
  async function persist() {
    setRev((r) => r + 1);
    try {
      await onSaved?.();
      setNotice(null);
    } catch {
      setNotice(strings.noIndexedDb); // the edit stays in memory; the copy in the browser could not be written
    }
  }
  function saveEntry(existing: VaultEntry | null, draft: EntryDraft) {
    const saved = existing ? vault.update({ ...existing, ...draft }) : vault.add(draft);
    setSelectedId(saved.id);
    afterClose.current = () => focusRow(saved.id);
    setDialog(null);
    void persist();
  }
  function deleteEntry(e: VaultEntry) {
    vault.delete(e.id);
    setSelectedId(null);
    afterClose.current = () => gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    setDialog(null);
    void persist();
  }

  function onRootKey(ev: ReactKeyboardEvent) {
    const mod = ev.ctrlKey || ev.metaKey;
    const inField = ev.target instanceof HTMLInputElement;
    if (ev.altKey && ev.code === 'KeyL') return void (ev.preventDefault(), lock());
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
      else if (drawer) setDrawer(false);
      else if (pageEntry) history.back();
    }
  }

  function onGridKey(ev: ReactKeyboardEvent) {
    const i = rows.findIndex((e) => e.id === (ev.target as HTMLElement).dataset.id);
    const go = (n: number) => rows[n] && (ev.preventDefault(), focusRow(rows[n].id));
    if (ev.key === 'ArrowDown') go(Math.min(i + 1, rows.length - 1));
    else if (ev.key === 'ArrowUp') go(Math.max(i - 1, 0));
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(rows.length - 1);
    else if (ev.key === 'Delete' && i >= 0) (ev.preventDefault(), openDialog({ kind: 'delete', entry: rows[i] }));
    else if (ev.key === 'Enter' && i >= 0) {
      ev.preventDefault();
      if (!narrow && !details) openDialog({ kind: 'editor', entry: rows[i] }); // no panel to focus: open the editor
      else openEntry(rows[i].id);
    }
    else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key !== ' ' && ev.key !== '/') searchRef.current?.focus();
  }

  const title = query.trim() !== '' ? strings.searchLabel : filter.kind === 'folder' ? filter.name : filter.kind === 'tag' ? `#${filter.tag}` : strings.allEntries;
  const sortBtn = (key: SortKey, label: string, cls?: string) => (
    <div role="columnheader" className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 1 ? -1 : 1 })}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </div>
  );

  const keyedRow = (e: VaultEntry) => (
    <div key={e.id} role="row" className="row" data-id={e.id} aria-selected={e.id === selected?.id}
      tabIndex={e.id === (selected?.id ?? rows[0]?.id) ? 0 : -1}
      onClick={() => (narrow ? openEntry(e.id) : setSelectedId(e.id))} onDoubleClick={() => openEntry(e.id)}>
      <div role="gridcell" className="c name">
        <span className="tile" aria-hidden="true">{(e.title || '?').slice(0, 1).toUpperCase()}</span>
        <span className="t">{e.title || strings.untitled}<small>{e.username}</small></span>
      </div>
      <div role="gridcell" className="c wide">{e.username}</div>
      <div role="gridcell" className="c wide">{e.url}</div>
      <div role="gridcell" className="c wide">{new Date(e.updatedAt).toLocaleDateString('ru-RU')}</div>
      {narrow && (
        <div role="gridcell" className="c">
          <button type="button" className="icon" tabIndex={-1} aria-label={`${strings.copyPassword}: ${e.title}`}
            onClick={(ev) => (ev.stopPropagation(), void clip.copyPassword(e.password))}>🔑</button>
        </div>
      )}
    </div>
  );

  let body;
  if (rows.length === 0) {
    const searching = query.trim() !== '';
    body = (
      <div className="empty-state">
        <h2>
          {searching ? strings.noResultsTitle(query.trim()) : all.length === 0 ? strings.emptyVaultTitle
            : filter.kind === 'folder' ? strings.emptyFolderTitle(filter.name)
            : filter.kind === 'tag' ? strings.emptyTagTitle(filter.tag) : strings.emptyVaultTitle}
        </h2>
        <p>{searching ? strings.noResultsText : all.length === 0 ? strings.emptyVaultText : ''}</p>
        {searching && <button type="button" onClick={() => setQuery('')}>{strings.clearSearch}</button>}
        {!searching && (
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
      <div role="grid" aria-label={strings.entriesLabel} aria-rowcount={rows.length} ref={gridRef} onKeyDown={onGridKey} className="kgrid">
        <div role="row" className="krow khead">
          {sortBtn('title', strings.colTitle)}{sortBtn('username', strings.colLogin)}
          <div role="columnheader">{strings.colPassword}</div>
          {sortBtn('url', strings.colUrl)}{sortBtn('notes', strings.colNotes, 'c-notes')}
        </div>
        {rows.map((e) => (
          <div key={e.id} role="row" className="krow" data-id={e.id} aria-selected={e.id === selected?.id}
            tabIndex={e.id === (selected?.id ?? rows[0]?.id) ? 0 : -1}
            onFocus={() => setSelectedId(e.id)} onClick={() => setSelectedId(e.id)} onDoubleClick={() => openDialog({ kind: 'editor', entry: e })}>
            <div role="gridcell" className="c">{e.title || strings.untitled}</div>
            <div role="gridcell" className="c">{e.username}</div>
            <div role="gridcell" className="c secret">{MASK}</div>
            <div role="gridcell" className="c">{e.url}</div>
            <div role="gridcell" className="c c-notes">{firstLine(e.notes)}</div>
          </div>
        ))}
      </div>
    );
  }

  const navItem = (label: string, count: number, active: boolean, f: Filter, depth = 0) => (
    <button type="button" className="nav-item" style={{ paddingLeft: 8 + depth * 16 }} aria-current={active ? 'true' : undefined}
      onClick={() => pick(f)}>
      <span>{label}</span><span className="n">{count}</span>
    </button>
  );

  const sidebar = (
    <nav className="sidebar" aria-label={strings.navFolders} data-open={drawer}>
      {navItem(strings.allEntries, all.length, filter.kind === 'all', { kind: 'all' })}
      {folders.map((n) =>
        <div key={n.folder.id}>{navItem(n.folder.name, n.totalEntryCount, filter.kind === 'folder' && filter.id === n.folder.id,
          { kind: 'folder', id: n.folder.id, name: n.folder.name }, n.depth - 1)}</div>)}
      {tags.length > 0 && <h2 className="nav-h">{strings.tagsHeading}</h2>}
      <div className="tags">
        {tags.map((t) => (
          <button key={t.tag} type="button" className="chip" aria-pressed={filter.kind === 'tag' && filter.tag === t.tag}
            onClick={() => pick({ kind: 'tag', tag: t.tag })}>#{t.tag} <span className="n">{t.count}</span></button>
        ))}
      </div>
      {narrow && transfer && (
        <div className="drawer-acts">
          <button type="button" onClick={() => (setDrawer(false), openDialog({ kind: 'import' }))}>{strings.importCsv}…</button>
          <button type="button" onClick={() => (setDrawer(false), openDialog({ kind: 'exportCsv' }))}>{strings.exportCsv}…</button>
          <button type="button" onClick={() => downloadSanduq(transfer)}>{strings.exportSanduq}</button>
        </div>
      )}
    </nav>
  );

  const detail = current && (
    <Detail key={current.id} entry={current} path={current.folderId ? vault.pathOf(current.folderId).map((f) => f.name).join(' › ') : ''}
      clip={clip} onOpenSite={() => openSite(current)} onEdit={() => openDialog({ kind: 'editor', entry: current })} onBack={pageEntry ? () => history.back() : undefined} />
  );

  const href = current && safeUrl(current.url);
  const menus: MenuDef[] = [
    { label: strings.menuFile, items: [
      { label: strings.syncNow, onSelect: () => sync?.retry(), disabled: !sync },
      ...(transfer ? [
        { label: `${strings.importCsv}…`, onSelect: () => openDialog({ kind: 'import' }) },
        { label: `${strings.exportCsv}…`, onSelect: () => openDialog({ kind: 'exportCsv' }) },
        { label: strings.exportSanduq, onSelect: () => downloadSanduq(transfer) },
      ] : []),
      { label: strings.lock, onSelect: lock, keys: 'Alt+L' },
    ] },
    { label: strings.menuEdit, items: [
      { label: `${strings.addEntry}…`, onSelect: () => openDialog({ kind: 'editor', entry: null }), keys: 'Alt+N' },
      { label: `${strings.editEntry}…`, onSelect: () => current && openDialog({ kind: 'editor', entry: current }), disabled: !current, keys: 'Ctrl+E' },
      { label: strings.deleteEntry, onSelect: () => current && openDialog({ kind: 'delete', entry: current }), disabled: !current, keys: 'Del' },
      { label: strings.copyLogin, onSelect: () => current && void clip.copyLogin(current.username), disabled: !current, keys: 'Ctrl+B' },
      { label: strings.copyPassword, onSelect: () => current && void clip.copyPassword(current.password), disabled: !current, keys: 'Ctrl+C' },
      { label: strings.openSite, onSelect: () => openSite(current), disabled: !href, keys: 'Ctrl+U' },
    ] },
    { label: strings.menuView, items: [
      { label: strings.detailsPanel, checked: details, onSelect: () => { writeDetails(!details); setDetails(!details); } },
    ] },
    { label: strings.menuTools, items: [
      { label: `${strings.generatorTitle}…`, onSelect: () => openDialog({ kind: 'generator' }), keys: 'Ctrl+G' },
    ] },
  ];

  return (
    <div className={narrow ? 'vault-screen' : 'vault-screen wide'} onKeyDown={onRootKey}>
      <a className="skip" href="#entries" onClick={(e) => (e.preventDefault(), gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus())}>
        {strings.skipToList}
      </a>
      {!narrow && (
        <div className="menurow">
          <button type="button" className="menu-btn" aria-expanded={drawer} aria-label={strings.menu} onClick={() => setDrawer(!drawer)}>☰</button>
          <span className="brand">{strings.appName}</span>
          <MenuBar label={strings.menuBar} menus={menus} />
        </div>
      )}
      <header className="toolbar">
        {narrow && <button type="button" className="menu-btn" aria-expanded={drawer} aria-label={strings.menu} onClick={() => setDrawer(!drawer)}>☰</button>}
        {narrow ? (
          <input ref={searchRef} type="search" className="search" aria-label={strings.searchLabel} placeholder={`${strings.searchLabel}  Ctrl+F`}
            autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
        ) : (
          <>
            <button type="button" disabled={!sync} onClick={() => sync?.retry()}>{strings.syncNow}</button>
            <button type="button" className="primary" title={strings.newEntryHint} aria-keyshortcuts="Alt+N" onClick={() => openDialog({ kind: 'editor', entry: null })}>{strings.addEntry} ▼</button>
            <button type="button" disabled={!current} title={strings.editHint} aria-keyshortcuts="Control+E" onClick={() => current && openDialog({ kind: 'editor', entry: current })}>{strings.editEntry}</button>
            <button type="button" disabled={!current} onClick={() => current && openDialog({ kind: 'delete', entry: current })}>{strings.deleteEntry}</button>
            {current && <button type="button" title={strings.copyLoginHint} aria-keyshortcuts="Control+B" onClick={() => void clip.copyLogin(current.username)}>{strings.copyLogin}</button>}
            {current && <button type="button" title={strings.copyPasswordHint} aria-keyshortcuts="Control+C" onClick={() => void clip.copyPassword(current.password)}>{strings.copyPassword}</button>}
            {current && safeUrl(current.url) && <a className="btn" href={safeUrl(current.url)!} target="_blank" rel="noopener noreferrer" title={strings.openSiteHint}>{strings.openSite}</a>}
            <button type="button" title={strings.generatorHint} aria-keyshortcuts="Control+G" onClick={() => openDialog({ kind: 'generator' })}>{strings.generatorTitle}</button>
            <input ref={searchRef} type="search" className="search" aria-label={strings.searchLabel} placeholder={`${strings.searchLabel}  Ctrl+F`}
              autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          </>
        )}
        {narrow && (
          <>
            <button type="button" className="primary" title={strings.newEntryHint} aria-keyshortcuts="Alt+N" onClick={() => openDialog({ kind: 'editor', entry: null })}>+ {strings.newEntry}</button>
            <button type="button" title={strings.generatorHint} aria-keyshortcuts="Control+G" onClick={() => openDialog({ kind: 'generator' })}>{strings.generatorTitle}</button>
          </>
        )}
        <button type="button" className="lock" title={strings.lockHint} aria-keyshortcuts="Alt+L" onClick={lock}>🔒 {strings.lock}</button>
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
                <h1 className="list-head">{title} <span className="count">{strings.entriesCount(rows.length)}</span></h1>
                {body}
              </main>
              <aside className="detail" aria-label={strings.entryLabel} ref={detailRef} tabIndex={-1}>
                {detail ?? <p className="d-empty">{strings.selectEntry}</p>}
              </aside>
            </>
          ) : (
            <div className="kp-main">
              <main id="entries" className="list" aria-label={strings.entriesLabel}>{body}</main>
              {details && (
                <aside className="kp-detail" aria-label={strings.entryLabel} ref={detailRef} tabIndex={-1}>
                  {current ? (
                    <DetailLine key={current.id} entry={current} clip={clip}
                      path={current.folderId ? vault.pathOf(current.folderId).map((f) => f.name).join(' › ') : ''} />
                  ) : <p className="d-empty">{strings.selectEntry}</p>}
                </aside>
              )}
            </div>
          )}
        </div>
      )}
      <footer className="statusbar">
        <div role="status" aria-live="polite" className="msg">
          {clip.toast ? <>{clip.toast.text}{clip.toast.left !== undefined && <span aria-hidden="true">{strings.clearsIn(clip.toast.left)}</span>}</> : !narrow && strings.ready}
        </div>
        {sync && <SyncStatusText sync={sync} />}
        <span>{narrow ? strings.entriesCount(all.length) : strings.selectedOf(selected ? 1 : 0, all.length)}</span>
        {lockMsLeft && <LockCountdown msLeft={lockMsLeft} />}
      </footer>
      {dialog?.kind === 'editor' && (
        <EntryEditor entry={dialog.entry} generate={generate} folders={folderOptions}
          defaultFolderId={filter.kind === 'folder' ? filter.id : ''}
          onSave={(draft) => saveEntry(dialog.entry, draft)}
          onDelete={dialog.entry ? () => deleteEntry(dialog.entry!) : undefined}
          onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && (
        <Confirm danger title={strings.deleteTitle(dialog.entry.title || strings.untitled)} text={strings.deleteText}
          yes={strings.delete} no={strings.cancel} onYes={() => deleteEntry(dialog.entry)} onNo={() => setDialog(null)} />
      )}
      {dialog?.kind === 'import' && transfer && (
        <ImportDialog vault={vault} port={transfer} onClose={() => setDialog(null)}
          onImported={() => { setDialog(null); void persist(); }} />
      )}
      {dialog?.kind === 'exportCsv' && transfer && <ExportCsvDialog vault={vault} port={transfer} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'generator' && (
        <GeneratorDialog generate={generate} onClose={() => setDialog(null)} onCopy={(pw) => void clip.copyPassword(pw)} />
      )}
    </div>
  );
}

function Detail(props: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard>; onOpenSite: () => void; onEdit: () => void; onBack?: () => void }) {
  const { entry: e, clip } = props;
  const [shown, setShown] = useState(false);
  const href = safeUrl(e.url);
  return (
    <div className="d">
      {props.onBack && <button type="button" onClick={props.onBack}>‹ {strings.back}</button>}
      <h2>{e.title || strings.untitled}</h2>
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
          <button type="button" aria-label={strings.copyField(strings.fieldLogin)} onClick={() => void clip.copyLogin(e.username)}>⧉</button></dd>
        <dt>{strings.fieldPassword}</dt>
        <dd>
          <span className="secret" translate="no" spellCheck={false} data-testid="password">{shown ? e.password : '••••••••••••'}</span>
          <button type="button" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} onClick={() => setShown(!shown)}>👁</button>
          <button type="button" aria-label={strings.copyField(strings.fieldPassword)} onClick={() => void clip.copyPassword(e.password)}>⧉</button>
        </dd>
        {e.url !== '' && (<><dt>{strings.fieldSite}</dt><dd translate="no">{e.url}</dd></>)}
        {e.tags.length > 0 && (<><dt>{strings.fieldTags}</dt><dd>{e.tags.map((t) => `#${t}`).join(' ')}</dd></>)}
        {e.notes !== '' && (<><dt>{strings.fieldNotes}</dt><dd className="notes">{e.notes}</dd></>)}
      </dl>
      <p className="meta">{strings.changedOn(new Date(e.updatedAt))} · {strings.createdOn(new Date(e.createdAt))}</p>
    </div>
  );
}
