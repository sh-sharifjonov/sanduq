import { useEffect, useRef, useState } from 'react';

const DELAY_MS = 450;

/**
 * Themed tooltips instead of the OS ones: while the pointer or keyboard focus is on an element with a `title`,
 * the title is moved to `data-tip` (so the browser draws nothing), shown in a .tooltip, and restored on leave.
 * One delegated listener for the whole app; no per-element code. Touch devices never fire pointerover with a mouse, so nothing shows there.
 */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const cur = useRef<HTMLElement | null>(null);
  const timer = useRef<number>(0);

  useEffect(() => {
    const restore = () => {
      window.clearTimeout(timer.current);
      const el = cur.current;
      if (el?.dataset.tip !== undefined) { el.title = el.dataset.tip; delete el.dataset.tip; }
      cur.current = null;
      setTip(null);
    };
    const enter = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[title]');
      if (!el || el === cur.current || !el.title) return;
      restore();
      cur.current = el;
      el.dataset.tip = el.title;
      el.removeAttribute('title');
      timer.current = window.setTimeout(() => {
        const r = el.getBoundingClientRect();
        setTip({ text: el.dataset.tip ?? '', x: r.left + r.width / 2, y: r.bottom + 8 });
      }, DELAY_MS);
    };
    const leave = (e: Event) => { if (cur.current && !(e.target as Element).closest?.('[data-tip]')) return; restore(); };
    const hide = () => restore();
    document.addEventListener('pointerover', enter);
    document.addEventListener('focusin', enter);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide);
    document.addEventListener('keydown', hide);
    document.addEventListener('scroll', hide, true);
    return () => {
      restore();
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('focusin', enter);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('keydown', hide);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);

  // left/top via the style prop (CSSOM, allowed by CSP style-src 'self'); translate centres it under the element
  return tip ? <div className="tooltip" role="tooltip" style={{ left: Math.max(8, tip.x), top: tip.y, translate: '-50% 0' }}>{tip.text}</div> : null;
}
