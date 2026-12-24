import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { totpCode } from 'sanduq-core/src/totp';

/**
 * Runs INSIDE the page (executeScript serialises it): no imports, no outer names.
 * Fills visible fields only and never submits. Returns whether anything was filled.
 */
export function fillPage(username: string, password: string, code: string): boolean {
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
  let filled = false;
  const put = (i: HTMLInputElement | undefined, value: string) => {
    if (!i || !value) return;
    i.focus();
    i.value = value;
    i.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    i.dispatchEvent(new Event('change', { bubbles: true }));
    filled = true;
  };

  const otp = usable.find((i) => hint(i, 'one-time-code'));
  const passwords = usable.filter((i) => i.type === 'password' && i !== otp);
  const texts = usable.filter((i) => ['text', 'email', 'tel'].includes(i.type) && i !== otp);
  const pw = passwords.find((i) => hint(i, 'current-password')) ?? passwords.find((i) => !hint(i, 'new-password')) ?? passwords[0];
  if (pw) {
    const before = texts.filter((i) => i.form === pw.form && inputs.indexOf(i) < inputs.indexOf(pw));
    put(before.find((i) => hint(i, 'username')) ?? before.at(-1), username);
    put(pw, password);
  } else if (!otp || !code) {
    // Two-step sign-in: the first page asks for the login only.
    put(texts.find((i) => hint(i, 'username')) ?? texts.find((i) => i.type === 'email' || hint(i, 'email'))
      ?? texts.find((i) => /user|login|mail|phone|account|ident/i.test(`${i.name} ${i.id}`)), username);
  }
  put(otp, code);
  return filled;
}

/** Documents of the tab the user acted on (activeTab): the top one and the frames of its own origin. */
async function documents(tabId: number) {
  const all = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => self.origin });
  const origin = all.find((r) => r.frameId === 0)?.result ?? null;
  return { origin, ids: all.filter((r) => r.result === origin).map((r) => r.documentId) };
}

/** null: a page extensions may not touch (chrome://, the web store) or not a site. */
export async function pageOrigin(tabId: number): Promise<string | null> {
  try {
    const { origin } = await documents(tabId);
    return origin && /^https?:/.test(origin) ? origin : null;
  } catch {
    return null;
  }
}

/** `origin` is the site the user saw or that matched: if the tab went elsewhere meanwhile, nothing is sent to it. */
export async function fillTab(tabId: number, origin: string, e: VaultEntry): Promise<boolean> {
  try {
    const now = await documents(tabId);
    if (now.origin !== origin) return false;
    // documentIds, not the tab: a page that loads between the two calls gets nothing.
    const done = await chrome.scripting.executeScript({
      target: { tabId, documentIds: now.ids }, func: fillPage, args: [e.username, e.password, totpCode(e.totp)?.code ?? ''],
    });
    return done.some((r) => r.result === true);
  } catch {
    return false;
  }
}
