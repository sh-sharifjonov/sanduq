// Menu bar of the KeePass-style main screen (UI.md §5.5): ARIA menubar > menu > menuitem. Only working items are passed in.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

export interface MenuItem {
  /** Command id: the native Electron menu reports clicks by id (UI.md 5.12). Items without id stay page-only. */
  id?: string;
  /** Native only: registered accelerator (Electron syntax) / label-only accelerator the page handles itself. */
  accel?: string;
  accelLabel?: string;
  /** Native only: separator before this item. */
  sep?: boolean;
  /** Native only: no page counterpart (Exit); filtered out of the page MenuBar. */
  nativeOnly?: boolean;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Present = a checkbox item (menuitemcheckbox). */
  checked?: boolean;
  /** Shown on the right and exposed as aria-keyshortcuts. */
  keys?: string;
}
export interface MenuDef { label: string; items: MenuItem[] }

export function MenuBar({ menus, label }: { menus: MenuDef[]; label: string }) {
  const [active, setActive] = useState(0); // roving tabindex among the top-level items
  const [open, setOpen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const topButton = (i: number) => root.current?.querySelectorAll<HTMLElement>('[role=menubar] > button')[i];
  const focusTop = (i: number) => queueMicrotask(() => topButton(i)?.focus());
  const focusItem = (menu: number, at: 'first' | 'last' | number) =>
    queueMicrotask(() => {
      const items = [...(root.current?.querySelectorAll<HTMLElement>(`[data-menu="${menu}"] [role^=menuitem]:not([aria-disabled=true])`) ?? [])];
      (at === 'first' ? items[0] : at === 'last' ? items.at(-1) : items[at])?.focus();
    });

  useEffect(() => {
    if (open === null) return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function show(i: number, at?: 'first' | 'last') {
    setActive(i);
    setOpen(i);
    if (at) focusItem(i, at);
  }
  function onBarKey(ev: ReactKeyboardEvent, i: number) {
    const n = menus.length;
    const move = (to: number) => {
      ev.preventDefault();
      ev.stopPropagation();
      setActive(to);
      if (open !== null) setOpen(to);
      focusTop(to);
    };
    if (ev.key === 'ArrowRight') move((i + 1) % n);
    else if (ev.key === 'ArrowLeft') move((i + n - 1) % n);
    else if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') (ev.preventDefault(), ev.stopPropagation(), show(i, 'first'));
    else if (ev.key === 'ArrowUp') (ev.preventDefault(), ev.stopPropagation(), show(i, 'last'));
    else if (ev.key === 'Escape' && open !== null) (ev.preventDefault(), ev.stopPropagation(), setOpen(null));
  }
  function onMenuKey(ev: ReactKeyboardEvent, i: number) {
    const items = [...ev.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled=true])')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => (ev.preventDefault(), items[(to + items.length) % items.length]?.focus());
    ev.stopPropagation();
    if (ev.key === 'ArrowDown') go(at + 1);
    else if (ev.key === 'ArrowUp') go(at - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(-1);
    else if (ev.key === 'Escape' || ev.key === 'Tab') {
      if (ev.key === 'Escape') ev.preventDefault();
      setOpen(null);
      if (ev.key === 'Escape') focusTop(i);
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      const to = (i + (ev.key === 'ArrowRight' ? 1 : menus.length - 1)) % menus.length;
      show(to, 'first');
      focusTop(to);
      focusItem(to, 'first');
    }
  }

  return (
    <div className="menubar-wrap" ref={root}>
      <div role="menubar" aria-label={label} className="menubar">
        {menus.map((m, i) => (
          <button key={m.label} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === i}
            tabIndex={active === i ? 0 : -1} className="menubar-top"
            onClick={() => (open === i ? setOpen(null) : show(i))}
            onMouseEnter={() => open !== null && open !== i && show(i)}
            onKeyDown={(e) => onBarKey(e, i)}>
            {m.label}
          </button>
        ))}
      </div>
      {open !== null && (
        <div role="menu" className="menu" data-menu={open} aria-label={menus[open]!.label}
          style={{ left: `${topButton(open)?.offsetLeft ?? 0}px` }}
          onKeyDown={(e) => onMenuKey(e, open)}>
          {menus[open]!.items.map((it) => (
            <button key={it.label} type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={it.checked} aria-disabled={it.disabled ? true : undefined} aria-keyshortcuts={it.keys}
              tabIndex={-1}
              onClick={() => { if (it.disabled) return; topButton(open)?.focus(); setOpen(null); it.onSelect(); }}>
              <span className="mark" aria-hidden="true">{it.checked ? '✓' : ''}</span>
              <span>{it.label}</span>
              {it.keys && <span className="keys" aria-hidden="true">{it.keys}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
