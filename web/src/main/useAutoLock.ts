import { useEffect, useRef } from 'react';
import { strings } from '../strings';

export type LockReason = 'manual' | 'idle' | 'hidden' | 'pagehide' | 'otherTab' | 'screen' | 'sleep' | 'minimize' | 'close';

export const reasonText = (r: LockReason, autoLockMin: number): string | null =>
  r === 'idle' ? strings.lockedIdle(autoLockMin) : r === 'hidden' ? strings.lockedHidden : r === 'pagehide' ? strings.lockedPagehide : r === 'otherTab' ? strings.lockedOtherTab : r === 'screen' ? strings.lockedScreen : r === 'sleep' ? strings.lockedSleep : r === 'minimize' ? strings.lockedMinimize : null;

const ACTIVITY = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;

export interface AutoLock {
  /** Ms until the inactivity lock (wall clock). */
  msLeft(): number;
}

/**
 * Locks by wall-clock deadlines (Date.now), never by counting ticks: hidden tabs throttle timers, so every
 * return to the page (visibilitychange / focus) checks the elapsed time BEFORE secrets are shown (SECURITY.md §4.2).
 * pagehide locks (bfcache); pageshow(persisted) locks again in case the frozen page kept its DOM.
 */
/** inactivityMin 0 = no inactivity lock. */
export function useAutoLock(opts: { inactivityMin: number; hiddenSec: number; onLock: (r: LockReason) => void }): AutoLock {
  const o = useRef(opts);
  o.current = opts;
  const last = useRef(Date.now());
  useEffect(() => {
    last.current = Date.now();
    let hiddenAt: number | null = document.visibilityState === 'hidden' ? Date.now() : null;
    let locked = false;
    const lock = (r: LockReason) => {
      if (locked && r !== 'pagehide') return;
      locked = true;
      o.current.onLock(r);
    };
    const check = () => {
      if (locked) return;
      const t = Date.now();
      if (hiddenAt !== null && t - hiddenAt >= o.current.hiddenSec * 1000) lock('hidden');
      else if (o.current.inactivityMin > 0 && t - last.current >= o.current.inactivityMin * 60_000) lock('idle');
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt ??= Date.now();
        if (o.current.hiddenSec === 0) lock('hidden');
      } else {
        check(); // before anything renders secrets again
        hiddenAt = null;
      }
    };
    const touch = () => { last.current = Date.now(); };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) lock('pagehide'); else check(); };
    const onHide = () => lock('pagehide');
    const iv = setInterval(check, 1000);
    for (const e of ACTIVITY) document.addEventListener(e, touch, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', check);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      clearInterval(iv);
      for (const e of ACTIVITY) document.removeEventListener(e, touch);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', check);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);
  return { msLeft: () => last.current + o.current.inactivityMin * 60_000 - Date.now() };
}
