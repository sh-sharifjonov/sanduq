import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { totpCode } from 'sanduq-core/src/totp';

export interface PageLogin { username: string; password: string }
/** `isNew`: a generated password, it goes into «new password» and «repeat» instead of the sign-in field. */
export type FillTask = PageLogin & { code: string; isNew?: boolean };

/**
 * Runs INSIDE the page (executeScript serialises it): no imports, no outer names. Visible fields only, never submits.
 * With a task: fills, returns whether anything was filled. With null: returns what the user typed.
 */
export function onPage(task: FillTask | null): boolean | PageLogin {
  const inputs: HTMLInputElement[] = [];
  const walk = (root: Document | ShadowRoot) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.tagName === 'INPUT') inputs.push(el as HTMLInputElement);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  const usable = inputs.filter((i) => !i.disabled && !i.readOnly && i.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  const hint = (i: HTMLInputElement, token: string) => (i.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes(token);
  const otp = usable.find((i) => hint(i, 'one-time-code'));
  const passwords = usable.filter((i) => i.type === 'password' && i !== otp);
  const texts = usable.filter((i) => ['text', 'email', 'tel'].includes(i.type) && i !== otp);
  const loginField = (): HTMLInputElement | undefined => {
    const first = passwords[0];
    if (!first) // Two-step sign-in: the first page asks for the login only.
      return texts.find((i) => hint(i, 'username')) ?? texts.find((i) => i.type === 'email' || hint(i, 'email'))
        ?? texts.find((i) => /user|login|mail|phone|account|ident/i.test(`${i.name} ${i.id}`));
    const before = texts.filter((i) => i.form === first.form && inputs.indexOf(i) < inputs.indexOf(first));
    return before.find((i) => hint(i, 'username')) ?? before.at(-1);
  };

  if (!task) {
    const typed = passwords.filter((i) => i.value !== '');
    // Current, new, repeat: the last one is the password to keep.
    return { username: loginField()?.value.trim() ?? '', password: (typed.find((i) => hint(i, 'new-password')) ?? typed.at(-1))?.value ?? '' };
  }

  let filled = false;
  const put = (i: HTMLInputElement | undefined, value: string) => {
    if (!i || !value) return;
    i.focus();
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    i.dispatchEvent(new Event('change', { bubbles: true }));
    filled = true;
  };
  if (task.isNew) {
    const fresh = passwords.filter((i) => !hint(i, 'current-password'));
    if (fresh.length > 2) fresh.shift(); // unmarked «current, new, repeat»
    if (fresh.length > 0) put(loginField(), task.username);
    for (const i of fresh) put(i, task.password);
    return filled;
  }
  if (passwords.length > 0 || !otp || !task.code) put(loginField(), task.username);
  put(passwords.find((i) => hint(i, 'current-password')) ?? passwords.find((i) => !hint(i, 'new-password')) ?? passwords[0], task.password);
  put(otp, task.code);
  return filled;
}

/** injectImmediately everywhere: by default Chrome waits for the page to finish loading. Documents of the tab the user acted on (activeTab): the top one and the frames of its own origin. */
async function documents(tabId: number) {
  const all = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, injectImmediately: true, func: () => self.origin });
  const origin = all.find((r) => r.frameId === 0)?.result ?? null;
  return { origin, top: all.find((r) => r.frameId === 0)?.documentId, ids: all.filter((r) => r.result === origin).map((r) => r.documentId) };
}

/** The site of the tab; null: not a site (chrome://). From the address, not from the page: a page still loading would keep us waiting. */
export function siteOf(tab: chrome.tabs.Tab | undefined): string | null {
  if (!tab?.url || !/^https?:/.test(tab.url)) return null;
  return new URL(tab.url).origin;
}

/**
 * `origin` is the site the user saw or that matched: if the tab went elsewhere meanwhile, nothing is sent to it.
 * `doc`: the top document where the icon was clicked (ADR 0015); another one, even of the same site, gets nothing.
 */
async function run(tabId: number, origin: string, task: FillTask | null, doc?: string): Promise<(boolean | PageLogin)[]> {
  try {
    const now = await documents(tabId);
    if (now.origin !== origin || (doc !== undefined && now.top !== doc)) return [];
    // documentIds, not the tab: a page that loads between the two calls gets nothing.
    const done = await chrome.scripting.executeScript({ target: { tabId, documentIds: now.ids }, injectImmediately: true, func: onPage, args: [task] });
    return done.flatMap((r) => (r.result === undefined || r.result === null ? [] : [r.result]));
  } catch {
    return [];
  }
}

export const fillTab = async (tabId: number, origin: string, e: VaultEntry, doc?: string): Promise<boolean> =>
  (await run(tabId, origin, { username: e.username, password: e.password, code: totpCode(e.totp)?.code ?? '' }, doc)).includes(true);

export const fillNewPassword = async (tabId: number, origin: string, login: PageLogin, doc?: string): Promise<boolean> =>
  (await run(tabId, origin, { username: login.username, password: login.password, code: '', isNew: true }, doc)).includes(true);

export async function readTab(tabId: number, origin: string, doc?: string): Promise<PageLogin> {
  const found = (await run(tabId, origin, null, doc)).filter((r) => typeof r === 'object');
  return found.find((r) => r.password) ?? found.find((r) => r.username) ?? { username: '', password: '' };
}
