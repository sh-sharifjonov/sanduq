// Small pieces of the KeePass-style screen (UI.md §5.5): popup menu, group-name dialog, help dialogs.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { validateFolderName } from 'sanduq-core/src/sanduq';
import { WORDLIST_ATTRIBUTION } from 'sanduq-core/src/passphrase';
import { strings } from '../strings';
import { Dialog } from './Editor';
import type { MenuItem } from './MenuBar';
import { desktopPlatform } from '../desktopSecure';
import pkg from '../../package.json';

const REPO_URL = 'https://github.com/sh-sharifjonov/sanduq';

/** Popup menu at a point (row context menu, «Добавить запись ▼»). Esc/Tab/click-away close it and focus returns to the opener. */
export function PopupMenu(props: { x: number; y: number; label: string; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  // At the right / bottom edge the menu moves back inside the window.
  const [at0, setAt] = useState({ left: props.x, top: props.y });
  useLayoutEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    setAt({ left: Math.max(8, Math.min(props.x, clientWidth - width - 8)), top: Math.max(8, Math.min(props.y, clientHeight - height - 8)) });
  }, [props.x, props.y]);
  const enabled = () => [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([aria-disabled=true])') ?? [])];
  const close = () => { opener.current?.focus(); props.onClose(); };
  useEffect(() => {
    enabled()[0]?.focus();
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) props.onClose(); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once on mount
  function onKeyDown(ev: ReactKeyboardEvent) {
    ev.stopPropagation(); // the screen's own shortcuts stay quiet while the menu is open
    const items = enabled();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => (ev.preventDefault(), items[(to + items.length) % items.length]?.focus());
    if (ev.key === 'ArrowDown') go(at + 1);
    else if (ev.key === 'ArrowUp') go(at - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(-1);
    else if (ev.key === 'Escape' || ev.key === 'Tab') { ev.preventDefault(); close(); }
  }
  return (
    <div ref={ref} role="menu" className="menu popup" aria-label={props.label} style={{ position: 'fixed', ...at0 }}
      onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      {props.items.map((it) => (
        <button key={it.label} type="button" role="menuitem" tabIndex={-1} aria-disabled={it.disabled ? true : undefined} aria-keyshortcuts={it.keys}
          onClick={() => { if (it.disabled) return; close(); it.onSelect(); }}>
          <span className="mark" aria-hidden="true" />
          <span>{it.label}</span>
          {it.keys && <span className="keys" aria-hidden="true">{it.keys}</span>}
        </button>
      ))}
    </div>
  );
}

/** Name of a group: create (parent hint) or rename. `onSubmit` may throw when the vault refuses (depth). */
export function GroupNameDialog(props: { title: string; hint?: string; initial: string; onSubmit: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(props.initial);
  const [error, setError] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    let valid: string;
    try { valid = validateFolderName(name); } catch { return setError(strings.groupNameInvalid); }
    try { props.onSubmit(valid); } catch { setError(strings.groupTooDeep); }
  }
  return (
    <Dialog title={props.title} onEscape={props.onClose}>
      <form onSubmit={submit} noValidate>
        {props.hint && <p>{props.hint}</p>}
        <label className="g-field">{strings.groupName}
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={error !== ''}
            aria-describedby={error ? 'group-err' : undefined} />
        </label>
        {error && <p id="group-err" role="alert" className="field-error">{error}</p>}
        <div className="modal-acts">
          <button type="submit" className="primary">{strings.save}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Pick one item from a list (move to group). Esc cancels. */
export function PickDialog(props: { title: string; options: { key: string; label: string; depth?: number }[]; onPick: (key: string) => void; onClose: () => void }) {
  return (
    <Dialog title={props.title} onEscape={props.onClose}>
      <div className="pick-list">
        {props.options.map((o) => (
          <button key={o.key} type="button" style={{ paddingLeft: 14 + (o.depth ?? 0) * 16 }} onClick={() => props.onPick(o.key)}>{o.label}</button>
        ))}
      </div>
    </Dialog>
  );
}

export const SHORTCUTS: [string, string][] = [
  ['Alt+N', strings.newEntry], ['Alt+Shift+N', strings.addGroup], ['Ctrl+E', strings.editEntry], ['Del', strings.deleteEntry],
  ['Ctrl+B', strings.copyLogin], ['Ctrl+C', strings.copyPassword], ['Ctrl+Shift+U', strings.copyUrl], ['Ctrl+U', strings.openSite],
  ['Ctrl+F', strings.findEntries], ['Ctrl+G', strings.generatorTitle], ['Alt+R', strings.syncNow], ['Alt+L', strings.lock],
  ['Alt+K', strings.duplicateEntry], ['Ctrl+A', strings.selectAll], ['Alt+M', strings.menuBar], ['F2', strings.editGroup], ['Shift+F10', strings.rowMenu], ['2× клик', strings.dblClickCopy],
];

export function HelpDialog({ kind, onClose }: { kind: 'shortcuts' | 'about'; onClose: () => void }) {
  // Set by /assets/build-hash.js (scripts/build-hash.mjs); absent in dev. The release hash is the website's, so Desktop shows none.
  const buildHash = desktopPlatform() ? undefined : (globalThis as { sanduqBuildHash?: string }).sanduqBuildHash;
  return (
    <Dialog title={kind === 'shortcuts' ? strings.shortcutsTitle : strings.aboutTitle} size={kind === 'shortcuts' ? 'mid' : undefined} onEscape={onClose}>
      {kind === 'shortcuts' ? (
        <dl className="shortcuts dl2">
          {SHORTCUTS.map(([k, what]) => (<Fragment key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></Fragment>))}
        </dl>
      ) : (
        <>
          <p><strong>{strings.aboutVersion(pkg.version)}</strong></p>
          <p>{strings.aboutText}</p>
          {buildHash && (
            <>
              <p>{strings.aboutBuildHash}: <code className="build-hash">{buildHash}</code></p>
              <p className="muted">{strings.aboutBuildHashHint}</p>
            </>
          )}
          <p><a href={REPO_URL} target="_blank" rel="noopener noreferrer">{strings.aboutRepo}</a></p>
          <p className="hint">{WORDLIST_ATTRIBUTION}</p>
        </>
      )}
      <div className="modal-acts"><button type="button" className="primary" onClick={onClose}>{strings.close}</button></div>
    </Dialog>
  );
}
