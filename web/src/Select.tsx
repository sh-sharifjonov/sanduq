import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption { value: string; label: string; depth?: number }

const MAX_LIST = 300;
const GAP = 6;
const EDGE = 8;

/**
 * Themed dropdown (WAI-ARIA select-only combobox): a real <button> + listbox, so nothing native is drawn.
 * The list is an overlay on <body> (position: fixed from the trigger's rect), so no card or dialog clips or scrolls with it:
 * it opens below, flips up when there is no room, caps its height with its own scroll, follows scrolling and closes on resize.
 * Keys: Arrow/Home/End move, letters jump to the option that starts with them, Enter/Space pick, Esc closes (and stops there: a surrounding dialog stays open), Tab closes.
 */
export function Select({ value, options, onChange, ariaLabel, className = '' }: {
  value: string; options: SelectOption[]; onChange: (v: string) => void; ariaLabel?: string; className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const [open, setOpen] = useState(false);
  const selected = Math.max(0, options.findIndex((o) => o.value === value));
  const [active, setActive] = useState(selected);
  const typed = useRef({ text: '', at: 0 });

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    const follow = (e: Event) => { if (!list.current?.contains(e.target as Node)) place(); }; // the list's own scrolling is not the page's
    document.addEventListener('mousedown', away);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', follow, true);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', follow, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- place only reads refs

  /** Fixed position from the trigger: below, or above when the room below is smaller than the list and the room above is larger. */
  function place() {
    const btn = root.current?.getBoundingClientRect();
    if (!btn) return;
    const natural = Math.min(MAX_LIST, list.current?.scrollHeight || MAX_LIST);
    const below = window.innerHeight - btn.bottom - GAP - EDGE;
    const above = btn.top - GAP - EDGE;
    const up = below < natural && above > below;
    const width = list.current?.offsetWidth ?? btn.width;
    const left = Math.max(EDGE, Math.min(btn.left, window.innerWidth - width - EDGE));
    setPos({ left, minWidth: btn.width, maxHeight: Math.max(60, Math.min(MAX_LIST, up ? above : below)), ...(up ? { bottom: window.innerHeight - btn.top + GAP } : { top: btn.bottom + GAP }) });
  }
  useEffect(() => { if (open) list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' }); }, [open, active]);
  useLayoutEffect(() => { if (open) place(); else setPos(null); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => { setActive(selected); setOpen(true); };
  const pick = (i: number) => { const o = options[i]; if (o) onChange(o.value); setOpen(false); };
  const move = (i: number) => setActive(Math.min(options.length - 1, Math.max(0, i)));

  const onKey = (e: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(active + 1); break;
      case 'ArrowUp': e.preventDefault(); move(active - 1); break;
      case 'Home': e.preventDefault(); move(0); break;
      case 'End': e.preventDefault(); move(options.length - 1); break;
      case 'Enter': case ' ': e.preventDefault(); pick(active); break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); setOpen(false); break;
      case 'Tab': setOpen(false); break;
      default: {
        if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) break;
        const now = Date.now();
        const text = (now - typed.current.at < 800 ? typed.current.text : '') + e.key.toLowerCase();
        typed.current = { text, at: now };
        const i = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
        if (i >= 0) setActive(i);
      }
    }
  };

  return (
    <span className={`select ${className}`.trim()} ref={root}>
      <button type="button" role="combobox" className="select-btn" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        <span className="select-val">{options[selected]?.label}</span>
        <svg className="select-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && createPortal(
        <ul id={`${id}-list`} ref={list} role="listbox" className="select-list" aria-label={ariaLabel} style={pos ?? { visibility: 'hidden' }}>
          {options.map((o, i) => (
            <li key={o.value} data-value={o.value} id={`${id}-${i}`} role="option" aria-selected={i === selected} data-active={i === active || undefined}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); pick(i); }}>
              {'  '.repeat(o.depth ?? 0)}{o.label}
            </li>
          ))}
        </ul>,
        document.body)}
    </span>
  );
}
