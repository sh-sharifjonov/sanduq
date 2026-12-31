// The Sanduq icon in the login field (ADR 0015). Runs INSIDE pages the user granted, in the isolated world; a classic script, so no imports
// of values. It holds no vault data, cannot fill, and says one thing to the extension: «the user clicked». Everything else is in the popup.
import type { PageAnswer, PageMessage } from './hint';

(() => {
  // Isolated world: the page does not see this. A second injection replaces the first one instead of drawing a second icon.
  const world = window as { sanduqHint?: () => void };
  world.sanduqHint?.();
  try {
    if (window.top!.origin !== self.origin) return; // the rule of fill.ts: frames of other sites are never filled
  } catch {
    return;
  }
  world.sanduqHint = stop;

  const SIZE = 20;
  const GAP = 6;
  const CLICK_PAUSE_MS = 1000;
  const life = new AbortController();
  const { signal } = life;
  const roots = new WeakSet<ShadowRoot>();
  let field: HTMLInputElement | null = null;
  let shift = 0;
  let timer = 0;
  let clickedAt = -CLICK_PAUSE_MS;

  const icon = document.createElement('div');
  const style = (el: HTMLElement | SVGElement, css: Record<string, string>) => {
    for (const [k, v] of Object.entries(css)) el.style.setProperty(k, v, 'important'); // the styles of the page lose, its CSP does not apply
  };
  style(icon, {
    all: 'initial', position: 'fixed', inset: 'auto', margin: '0', padding: '0', border: '0', background: 'none', overflow: 'visible',
    width: `${SIZE}px`, height: `${SIZE}px`,
  });
  icon.popover = 'manual'; // the top layer: above modal dialogs, no z-index, not clipped by the parents
  const button = document.createElement('button');
  button.type = 'button';
  button.tabIndex = -1; // the Tab order of the page stays; from the keyboard — the shortcut of the extension
  button.title = 'Открыть Sanduq';
  button.setAttribute('aria-label', button.title);
  style(button, { all: 'initial', display: 'block', width: `${SIZE}px`, height: `${SIZE}px`, cursor: 'pointer' });
  const svg = (name: string, attrs: Record<string, string>) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const mark = svg('svg', { viewBox: '0 0 1024 1024', width: String(SIZE), height: String(SIZE), 'aria-hidden': 'true' });
  mark.append(
    svg('rect', { width: '1024', height: '1024', rx: '232', fill: '#0C6144' }),
    svg('path', { fill: '#72E0A8', d: 'M256 456V452A196 196 0 0 1 452 256H732A76 76 0 0 1 808 332V408A76 76 0 0 1 732 484H284A28 28 0 0 1 256 456Z' }),
    svg('path', { fill: '#FFFFFF', d: 'M768 568V572A196 196 0 0 1 572 768H292A76 76 0 0 1 216 692V616A76 76 0 0 1 292 540H740A28 28 0 0 1 768 568Z' }),
  );
  button.append(mark);
  icon.attachShadow({ mode: 'closed' }).append(button);

  /** Gone completely: the user took the access back, or the extension was reloaded or removed. */
  function stop(): void {
    hide();
    life.abort();
    delete world.sanduqHint;
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* the extension is gone */ }
  }
  /** Anything but 'ok' (no permission, no extension) ends the script. */
  const ask = async (m: PageMessage): Promise<void> => {
    const answer: PageAnswer = await Promise.resolve().then(() => chrome.runtime.sendMessage(m) as Promise<PageAnswer>).catch(() => 'no');
    if (answer !== 'ok') stop();
  };
  function onMessage(m: unknown): void {
    if (m === 'hint-recheck') void ask('hint-allowed');
  }

  const usable = (i: HTMLInputElement) => !i.disabled && !i.readOnly && i.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** Decides only where the icon appears; what is filled is decided by onPage in fill.ts. */
  function isLogin(i: HTMLInputElement): boolean {
    if (!usable(i)) return false;
    if (i.type === 'password') return true;
    const typed = ['text', 'email', 'tel'];
    if (!typed.includes(i.type)) return false;
    const tokens = (i.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
    if (i.type === 'email' || ['username', 'email', 'one-time-code'].some((t) => tokens.includes(t))) return true;
    if (/user|login|mail|phone|account|ident/i.test(`${i.name} ${i.id}`)) return true;
    const all = [...(i.form ?? (i.getRootNode() as ParentNode)).querySelectorAll('input')].filter((x) => x.form === i.form && [...typed, 'password'].includes(x.type) && usable(x));
    return all[all.indexOf(i) + 1]?.type === 'password';
  }

  function place(): void {
    if (!field?.isConnected) return hide();
    const r = field.getBoundingClientRect();
    style(icon, { left: `${r.right - SIZE - GAP - shift}px`, top: `${r.top + (r.height - SIZE) / 2}px`, visibility: r.width < 80 || r.height < 14 ? 'hidden' : 'visible' });
  }

  function show(next: HTMLInputElement): void {
    if (field === next && icon.isConnected) return;
    hide();
    field = next;
    // Many sites draw their own «eye» at the right edge: step aside. Edge draws one that hit testing does not see.
    const r = next.getBoundingClientRect();
    const root = next.getRootNode() as Document | ShadowRoot;
    shift = next.type === 'password' && navigator.userAgent.includes('Edg/') ? SIZE + GAP : 0;
    for (let i = 0; i < 2; i++) {
      const there = root.elementFromPoint(r.right - SIZE / 2 - GAP - shift, r.top + r.height / 2);
      if (!there || there === next || there.contains(next)) break;
      shift += SIZE + GAP;
    }
    // Everything outside an open modal dialog is inert, so there the icon lives inside the dialog.
    let parent: Element = document.documentElement;
    for (let n: Element | undefined = next; n; n = (n.getRootNode() as Partial<ShadowRoot>).host) {
      const modal = n.closest('dialog:modal');
      if (modal) { parent = modal; break; }
    }
    parent.append(icon);
    icon.showPopover();
    place();
    timer = window.setInterval(place, 500); // only while the icon is shown: the page moved the field or removed it
  }

  function hide(): void {
    clearInterval(timer);
    field = null;
    icon.remove();
  }

  const consider = (el: EventTarget | null | undefined) => (el instanceof HTMLInputElement && isLogin(el) ? show(el) : hide());

  // No scan of the page and no MutationObserver: a field matters when it gets the focus. So forms added later and two-step sign-in just work.
  function onFocus(e: Event): void {
    if (!e.isTrusted) return;
    if (!chrome.runtime?.id) return stop(); // the extension was reloaded: its new script is already here
    const path = e.composedPath();
    for (const n of path) if (n instanceof ShadowRoot && !roots.has(n)) {
      roots.add(n); // a move of the focus inside one shadow root is not seen from outside
      n.addEventListener('focusin', onFocus, { signal });
    }
    consider(path[0]);
  }
  window.addEventListener('focusin', onFocus, { capture: true, signal });
  window.addEventListener('focusout', (e) => { if (e.isTrusted) hide(); }, { capture: true, signal });
  window.addEventListener('scroll', () => { if (field) place(); }, { capture: true, passive: true, signal });
  window.addEventListener('resize', () => { if (field) place(); }, { passive: true, signal });
  window.addEventListener('pageshow', (e) => { if (e.persisted) void ask('hint-allowed'); }, { signal }); // «Back»: the access may be gone by now

  button.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // the focus stays in the field
  button.addEventListener('click', (e) => {
    if (!e.isTrusted || performance.now() - clickedAt < CLICK_PAUSE_MS) return;
    clickedAt = performance.now();
    void ask('hint-open');
  }, { signal });
  chrome.runtime.onMessage.addListener(onMessage);

  let active = document.hasFocus() ? document.activeElement : null; // autofocus happened before this script
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active) consider(active);
})();
