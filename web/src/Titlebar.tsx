import { useEffect, useRef } from 'react';
import { Logo } from './Logo';
import { strings } from './strings';

interface Chrome { setOverlay(o: { color: string; symbolColor: string; height: number }): void }
const desktop = () => (window as unknown as { sanduqDesktop?: { platform?: string; chrome?: Chrome } }).sanduqDesktop;

const hex = (rgb: string): string | null => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  return m ? `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : null;
};

/**
 * Electron only: the app's own title row (docs/design/2.0 titlebar). The OS draws minimize/maximize/close on the right over it
 * (titleBarOverlay); this component reports the row's real colours and height so the overlay matches in every theme and screen.
 * The in-page menu and search of the main screen are portalled into #tb-slot.
 */
export function Titlebar({ title, theme }: { title?: string; theme: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    const chrome = desktop()?.chrome;
    if (!el) return;
    document.documentElement.dataset.platform = desktop()?.platform ?? '';
    if (!chrome) return;
    let last = '';
    const report = () => {
      const cs = getComputedStyle(el);
      const color = hex(cs.backgroundColor);
      const symbolColor = hex(cs.color);
      const height = Math.round(el.getBoundingClientRect().height);
      const key = `${color}${symbolColor}${height}`;
      if (key === last || !color || !symbolColor || height < 24) return;
      last = key;
      chrome.setOverlay({ color, symbolColor, height });
    };
    report();
    const watchers: (() => void)[] = [];
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(report);
      ro.observe(el);
      watchers.push(() => ro.disconnect());
    }
    const mo = new MutationObserver(report);
    mo.observe(el, { childList: true, subtree: true });
    watchers.push(() => mo.disconnect());
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', report);
    return () => { watchers.forEach((w) => w()); mq?.removeEventListener('change', report); };
  }, [theme, title]);
  return (
    <header className="titlebar" ref={ref}>
      <span className="tb-brand"><Logo size={22} />{strings.appName}</span>
      <div id="tb-slot" className="tb-slot" />
      {title && <span className="tb-title">{title}</span>}
    </header>
  );
}
