import type { AuthPort } from '../VaultFlow';

/** `out` — Google is not connected; `email: null` — connected, but Drive did not say whose account it is. */
export type Account = 'out' | { email: string | null };

/** The signed-in account's e-mail from Drive `about` (the drive.file scope allows it). Asked each time, never stored. */
export async function lookupAccount(auth: AuthPort): Promise<Account> {
  let token: string;
  try { token = await (auth.getAccessToken?.() ?? Promise.reject(new Error('no token'))); } catch { return 'out'; }
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${token}` } });
    const body = res.ok ? (await res.json().catch(() => null)) as { user?: { emailAddress?: unknown } } | null : null;
    const mail = body?.user?.emailAddress;
    return { email: typeof mail === 'string' && mail !== '' ? mail : null }; // refused or unreachable: connected, no e-mail
  } catch {
    return { email: null };
  }
}
