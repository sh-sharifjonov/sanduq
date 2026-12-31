// The icon in login fields (ADR 0015): off until the user grants a site. The granted permissions ARE the setting: nothing else is stored,
// so taking the access back in the browser's own settings turns the icon off as well.
import { SITE_ORIGIN } from './manifest';

/** https only: a page over http can be changed by anyone on the network; such a site (a router) is granted by itself. */
export const ALL_SITES = 'https://*/*';
export const HINT_SCRIPT = 'hint-page.js';
const OURS = `${SITE_ORIGIN}/*`;
const ID = 'hint';

/** From a page to the extension. A page script cannot send it, a compromised renderer can: it must be harmless. */
export type PageMessage = 'hint-open' | 'hint-allowed';
export type PageAnswer = 'ok' | 'no';

export const patternOf = (origin: string) => `${origin}/*`;

/** Match patterns the user granted; ours is mandatory and does not count. */
export const grantedSites = async (): Promise<string[]> => ((await chrome.permissions.getAll()).origins ?? []).filter((o) => o !== OURS);

export async function revokeSites(origins?: string[]): Promise<void> {
  const list = origins ?? await grantedSites();
  if (list.length > 0) await chrome.permissions.remove({ origins: list });
}

async function apply(): Promise<void> {
  const matches = await grantedSites();
  await chrome.scripting.unregisterContentScripts({ ids: [ID] }).catch(() => undefined); // was not registered
  if (matches.length > 0) await chrome.scripting.registerContentScripts([
    { id: ID, matches, excludeMatches: [OURS], js: [HINT_SCRIPT], allFrames: true, runAt: 'document_idle' }]);
  // Tabs already open: scripts there ask whether they may stay (no list of sites goes to the pages), then the granted ones get theirs.
  for (const { id } of await chrome.tabs.query({}))
    if (id !== undefined) void chrome.tabs.sendMessage(id, 'hint-recheck').catch(() => undefined);
  if (matches.length === 0) return;
  for (const { id, url } of await chrome.tabs.query({ url: matches }))
    if (id !== undefined && !url?.startsWith(`${SITE_ORIGIN}/`))
      void chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, files: [HINT_SCRIPT] }).catch(() => undefined);
}
let queue = Promise.resolve();
/** Scripts in pages = granted sites. One at a time: two events at once would register the same id twice. */
export const applyHint = (): Promise<void> => (queue = queue.then(apply).catch(() => undefined));

const allowed = async (origin: string | undefined): Promise<boolean> =>
  origin !== undefined && /^https?:/.test(origin) && origin !== SITE_ORIGIN && chrome.permissions.contains({ origins: [patternOf(origin)] });

/** `sender` is filled in by the browser, not by the page. */
export async function answerPage(m: unknown, { tab, origin }: chrome.runtime.MessageSender): Promise<PageAnswer> {
  if ((m !== 'hint-open' && m !== 'hint-allowed') || !await allowed(origin)) return 'no';
  if (m === 'hint-open' && tab?.id !== undefined && tab.active) await openFor(tab.id, tab.windowId, origin!);
  return 'ok';
}

/** The popup for exactly the document where the icon was clicked. It shows the site and waits for a click; nothing is filled here. */
async function openFor(tabId: number, windowId: number, origin: string): Promise<void> {
  const [top] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, injectImmediately: true, func: () => self.origin });
  if (top?.result !== origin) return;
  const popup = `popup.html?tab=${tabId}&doc=${top.documentId}`;
  try {
    await chrome.action.setPopup({ tabId, popup });
    await chrome.action.openPopup({ windowId });
  } catch {
    // «Browser window has no toolbar»: a sign-in window made by window.open(), an installed site. One small window of ours instead.
    // In a usual window it fails when the popup is just opening after another click: nothing more to do.
    if ((await chrome.windows.get(windowId)).type === 'normal') return;
    for (const c of await chrome.runtime.getContexts({ contextTypes: ['TAB'] }))
      if (c.documentUrl?.includes('/popup.html?')) await chrome.tabs.remove(c.tabId).catch(() => undefined);
    await chrome.windows.create({ url: popup, type: 'popup', width: 380, height: 600 });
  } finally {
    await chrome.action.setPopup({ tabId, popup: 'popup.html' }).catch(() => undefined);
  }
}

/** In the popup: the tab and the document from openFor(); null when the user opened it from the toolbar. */
export function hintedPage(): { tab: number; doc: string } | null {
  const q = new URLSearchParams(location.search);
  const [tab, doc] = [Number(q.get('tab')), q.get('doc')];
  return tab && doc ? { tab, doc } : null;
}
