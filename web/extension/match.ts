import type { VaultEntry } from 'sanduq-core/src/sanduq';

/**
 * Is the entry saved for this site? Same scheme (an https entry never goes to an http page), same port, and the same host
 * or a subdomain of the saved one: `github.com` fits `gist.github.com`, never `github.com.evil.com` or a parent domain.
 * shortcut: no Public Suffix List, so an entry saved for a shared parent (`github.io`) fits every site under it; add the list if that comes up.
 */
export function matchesSite(entryUrl: string, origin: string): boolean {
  const raw = entryUrl.trim();
  let saved: URL;
  let page: URL;
  try {
    saved = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    page = new URL(origin);
  } catch {
    return false;
  }
  if (saved.protocol !== 'https:' && saved.protocol !== 'http:') return false;
  if (page.protocol !== 'https:' && page.protocol !== saved.protocol) return false;
  if (saved.port !== page.port) return false;
  const host = saved.hostname.replace(/^www\./, '');
  return page.hostname === host || (host.includes('.') && page.hostname.endsWith(`.${host}`));
}

export const entriesFor = (entries: VaultEntry[], origin: string | null): VaultEntry[] =>
  origin === null ? [] : entries.filter((e) => matchesSite(e.url, origin));
