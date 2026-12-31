// Service worker: Google sign-in in a tab, the shortcut, the lock on idle, the clipboard wipe. It may die at any moment: all state is in store.ts.
import { DRIVE_FILE_SCOPE } from 'sanduq-sync/src/GoogleDriveRemote';
import { lookupAccount } from '../src/google/account';
import { AUTH_ENDPOINT, CALLBACK_PATH, GoogleAuthError, randomState, validateCallback } from '../src/google/GoogleAuth';
import { fillTab, siteOf } from './fill';
import { answerPage, applyHint, type PageAnswer } from './hint';
import { SITE_ORIGIN } from './manifest';
import { entriesFor } from './match';
import { DEFAULT_LOCK_MIN, local, lock, mergeWithPassword, openVault, reasonOf, saveLogin, session, syncVault, tokens, type NewLogin } from './store';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string;
// The redirect_uri already registered for the site: nothing to set up in Google Cloud. The page belongs to us.
const CALLBACK = SITE_ORIGIN + CALLBACK_PATH;
const SILENT_TIMEOUT_MS = 20_000;

/** Chrome refuses while the window is switching tabs, e.g. right after the sign-in tab closed: one more try. */
async function openPopup(): Promise<void> {
  await chrome.action.openPopup().catch(async () => {
    await new Promise((r) => setTimeout(r, 500));
    await chrome.action.openPopup().catch(() => undefined);
  });
}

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
    await syncVault();
    await session.remove('error');
  } catch (e) {
    await session.set(mine.silent && e instanceof GoogleAuthError ? { silentRefused: true } : { error: reasonOf(e) });
  }
  if (!mine.silent) await openPopup();
}

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url?.startsWith(CALLBACK)) return;
  const url = new URL(change.url);
  if (url.origin + url.pathname === CALLBACK) void finishSignIn(tabId, url);
});

/** `byHand`: the button; only then may a Google window appear. */
async function sync(byHand: boolean): Promise<void> {
  try {
    await syncVault();
    await session.remove('error');
  } catch (e) {
    // An entry saved here must reach Drive even if the popup is never opened again.
    if ((await local.get()).sync?.dirty) await chrome.alarms.create('sync', { delayInMinutes: 5 });
    const reason = reasonOf(e);
    if (reason !== 'needs-user-gesture') return session.set({ error: reason });
    if (byHand) await signIn(false);
    else if (!(await session.get()).silentRefused) await signIn(true);
  }
}

export type Message =
  | { type: 'sync'; byHand: boolean }
  | { type: 'save'; login: NewLogin; id?: string }
  | { type: 'merge'; password: string };
/** For 'save' and 'merge' the answer comes when the encrypted copy is written; the popup may close right after. */
export type Answer = 'ok' | 'wrong' | 'failed';

async function handle(m: Message): Promise<Answer> {
  if (m.type === 'sync') await sync(m.byHand);
  else if (m.type === 'merge') {
    const r = await mergeWithPassword(m.password);
    if (r === 'ok') await session.remove('error');
    return r;
  } else {
    if (!await saveLogin(m.login, m.id)) return 'failed';
    void sync(false);
  }
  return 'ok';
}
chrome.runtime.onMessage.addListener((m: Message, sender, answer: (a: Answer | PageAnswer) => void) => {
  // Only our own pages may sync, save and merge. A content script runs inside a site: it gets the two questions of ADR 0015.
  if (sender.origin === self.location.origin) handle(m).then(answer, () => answer('failed'));
  else answerPage(m, sender).then(answer, () => answer('no'));
  return true; // the answer is asynchronous
});

// By default content scripts can read and write storage.local, where the encrypted file is. Ours never needs it, a compromised page process must not have it.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
/** Registered scripts vanish with an update of the extension; onStartup also wakes the worker for the line above. */
chrome.runtime.onInstalled.addListener(() => void applyHint());
chrome.runtime.onStartup.addListener(() => void applyHint());
chrome.permissions.onAdded.addListener(() => void applyHint());
chrome.permissions.onRemoved.addListener(() => void applyHint());

/** One entry for the site: fill it. None, several, locked or no fields: the popup, where the user decides. */
chrome.commands.onCommand.addListener((command, tab) => void (async () => {
  if (command !== 'fill') return;
  const id = tab?.id;
  if (id !== undefined) {
    const origin = siteOf(tab);
    const vault = await openVault();
    const found = entriesFor(vault?.entriesList ?? [], origin);
    vault?.lock();
    if (origin && found.length === 1 && await fillTab(id, origin, found[0]!)) return;
  }
  await openPopup();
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

/** 'sync': unsent entries. 'clipboard': the popup is closed by then, and a service worker has no clipboard: a hidden page overwrites it. */
chrome.alarms.onAlarm.addListener((a) => void (async () => {
  if (a.name === 'sync') return sync(false);
  if (a.name !== 'clipboard') return;
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.CLIPBOARD], justification: 'Clear a copied password' });
  // The write reaches the system clipboard after execCommand returns; a page closed at once loses it (seen in Edge 159, every third time).
  await new Promise((r) => setTimeout(r, 1000));
  await chrome.offscreen.closeDocument();
})());
