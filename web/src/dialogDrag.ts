import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/**
 * Drag a dialog by its title like a native window (Dialog and the Settings dialog share it). Put the returned handler on the
 * title element. The offset is a CSS translate set through CSSOM (CSP allows it, unlike style="").
 * shortcut: the offset is not re-clamped on window resize; reopen the dialog if it ends up off-screen.
 */
export function useDialogDrag(box: RefObject<HTMLElement | null>): (ev: ReactPointerEvent) => void {
  const off = useRef({ x: 0, y: 0 });
  return (ev) => {
    const el = box.current;
    if (!el || ev.button !== 0 || (ev.target as HTMLElement).closest('button, input, select, textarea, a, [role=tab]')) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    const left = r.left - off.current.x, top = r.top - off.current.y; // position without the drag offset
    const sx = ev.clientX - off.current.x, sy = ev.clientY - off.current.y;
    const move = (e: PointerEvent) => {
      // at least 64 px of the dialog stay on screen; the title never goes above the top edge
      const x = Math.min(window.innerWidth - 64 - left, Math.max(64 - r.width - left, e.clientX - sx));
      const y = Math.min(window.innerHeight - 64 - top, Math.max(-top, e.clientY - sy));
      off.current = { x, y };
      el.style.translate = `${x}px ${y}px`;
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); el.classList.remove('dragging'); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    el.classList.add('dragging');
  };
}
