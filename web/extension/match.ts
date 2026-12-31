import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { matchesSite } from 'sanduq-core/src/siteMatch';

export { matchesSite };

export const entriesFor = (entries: VaultEntry[], origin: string | null): VaultEntry[] =>
  origin === null ? [] : entries.filter((e) => matchesSite(e.url, origin));
