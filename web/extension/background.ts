// Service worker: Google sign-in in a tab, the shortcut, the lock on idle, the clipboard wipe. It may die at any moment: all state is in store.ts.
import { DRIVE_FILE_SCOPE } from 'sanduq-sync/src/GoogleDriveRemote';
import { lookupAccount } from '../src/google/account';
import { AUTH_ENDPOINT, CALLBACK_PATH, randomState, validateCallback } from '../src/google/GoogleAuth';
import { fillTab, pageOrigin } from './fill';
import { SITE_ORIGIN } from './manifest';
import { entriesFor } from './match';
import { DEFAULT_LOCK_MIN, download, local, lock, openVault, reasonOf, session, tokens } from './store';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string;
// The redirect_uri already registered for the site: nothing to set up in Google Cloud. The page belongs to us.
const CALLBACK = SITE_ORIGIN + CALLBACK_PATH;
const SILENT_TIMEOUT_MS = 20_000;

/** `silent`: a background tab with prompt=none, which Google answers without showing anything. */
async function signIn(silent: boolean): Promise<void> {
  const [{ email }, { json }, [current]] = await Promise.all([
    session.get(), local.get(), chrome.tabs.query({ active: true, lastFocusedWindow: true })]);
  const state = randomState();
  const params = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: CALLBACK, response_type: 'token', scope: DRIVE_FILE_SCOPE, state,
  });
  if (email) params.set('login_hint', email);
  if (silent) params.set('prompt', 'none');
  else if (!json) params.set('prompt', 'select_account');
  await session.set({ signIn: { state, silent } });
  const tab = await chrome.tabs.create({ url: `${AUTH_ENDPOINT}?${params}`, active: !silent, openerTabId: current?.id });
  if (silent) setTimeout(() => void (async () => {
    if ((await session.get()).signIn?.state !== state) return;
    await session.remove('signIn');
    if (tab.id !== undefined) await chrome.tabs.remove(tab.id).catch(() => undefined); // offline: the tab hangs on an error page
  })(), SILENT_TIMEOUT_MS);
}

async function finishSignIn(tabId: number, url: URL): Promise<void> {
  const params = new URLSearchParams(url.hash.slice(1) || url.search.slice(1));
  const { signIn: mine } = await session.get();
  if (!mine || params.get('state') !== mine.state) return; // the site's own sign-in, or a forged callback
  await session.remove('signIn');
  await chrome.tabs.remove(tabId).catch(() => undefined);
  try {
    const t = await validateCallback(Object.fromEntries(params), CLIENT_ID);
    await session.set({ token: { value: t.token, expiresAt: t.expiresAt } });
    await session.remove('silentRefused');
    const account = await lookupAccount({ ...tokens, signIn: () => Promise.resolve(), cancel: () => undefined });
    if (account !== 'out') await session.set({ email: account.email });
    await download();
  } catch (e) {
    await session.set(mine.silent ? { silentRefused: true } : { error: reasonOf(e) });
  }
  if (!mine.silent) await chrome.action.openPopup().catch(() => undefined);
}

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url?.startsWith(CALLBACK)) return;
  const url = new URL(change.url);
  if (url.origin + url.pathname === CALLBACK) void finishSignIn(tabId, url);
});

/** From the popup: 'sync' (it opened, the copy is old) or 'syncNow' (the button). */
async function sync(byHand: boolean): Promise<void> {
  try {
    await download();
  } catch (e) {
    const reason = reasonOf(e);
    if (reason !== 'needs-user-gesture') return session.set({ error: reason });
    if (byHand) await signIn(false);
    else if (!(await session.get()).silentRefused) await signIn(true);
  }
}
export type Message = 'sync' | 'syncNow';
chrome.runtime.onMessage.addListener((m: Message) => { void sync(m === 'syncNow'); });

/** One entry for the site: fill it. None, several, locked or no fields: the popup, where the user decides. */
chrome.commands.onCommand.addListener((command, tab) => void (async () => {
  if (command !== 'fill') return;
  const id = tab?.id;
  if (id !== undefined) {
    const [vault, origin] = await Promise.all([openVault(), pageOrigin(id)]);
    const found = entriesFor(vault?.entriesList ?? [], origin);
    vault?.lock();
    if (origin && found.length === 1 && await fillTab(id, origin, found[0]!)) return;
  }
  await chrome.action.openPopup().catch(() => undefined);
})());

const lockSeconds = async () => ((await local.get()).lockMin ?? DEFAULT_LOCK_MIN) * 60;
/** The default detection interval is 60 s, so ours is set on every start of the worker. */
const watchIdle = async () => { const s = await lockSeconds(); if (s > 0) chrome.idle.setDetectionInterval(s); };
void watchIdle();
chrome.storage.local.onChanged.addListener((c) => { if (c.lockMin) void watchIdle(); });
chrome.idle.onStateChanged.addListener((state) => void (async () => {
  if (state === 'active') return;
  const s = await lockSeconds();
  if (state === 'locked' || (s > 0 && await chrome.idle.queryState(s) !== 'active')) await lock();
})());

/** The popup is closed by then, and a service worker has no clipboard: a hidden page overwrites it. */
chrome.alarms.onAlarm.addListener((a) => void (async () => {
  if (a.name !== 'clipboard') return;
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.CLIPBOARD], justification: 'Clear a copied password' });
  await chrome.offscreen.closeDocument();
})());
