import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface SelectOption { value: string; label: string; depth?: number }

/**
 * Themed dropdown (WAI-ARIA select-only combobox): a real <button> + listbox, so nothing native is drawn.
 * Keys: Arrow/Home/End move, Enter/Space pick, Esc closes (and stops there: a surrounding dialog stays open), Tab closes.
 */
export function Select({ value, options, onChange, ariaLabel, className = '' }: {
  value: string; options: SelectOption[]; onChange: (v: string) => void; ariaLabel?: string; className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const selected = Math.max(0, options.findIndex((o) => o.value === value));
  const [active, setActive] = useState(selected);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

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
      {open && (
        <ul id={`${id}-list`} role="listbox" className="select-list" aria-label={ariaLabel}>
          {options.map((o, i) => (
            <li key={o.value} data-value={o.value} id={`${id}-${i}`} role="option" aria-selected={i === selected} data-active={i === active || undefined}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); pick(i); }}>
              {'  '.repeat(o.depth ?? 0)}{o.label}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
