// @vitest-environment jsdom
// The icon in login fields (ADR 0015): what the page script may do, what the extension answers it, where the scripts are registered.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const event = () => ({ addListener: vi.fn(), removeListener: vi.fn() });
const OURS = 'https://sanduq.pages.dev/*';
let granted: string[] = [];
let openTabs: { id: number; url?: string }[] = [];
let topOrigin = 'https://x.test';
let windowType = 'normal';
const chromeStub = () => ({
  runtime: {
    id: 'ext', sendMessage: vi.fn(async (_: unknown): Promise<unknown> => 'ok'), onMessage: event(), onInstalled: event(), onStartup: event(),
    getContexts: vi.fn(async () => [{ documentUrl: 'chrome-extension://ext/popup.html?tab=1&doc=OLD', tabId: 70 }, { documentUrl: 'chrome-extension://ext/other.html', tabId: 71 }]),
  },
  permissions: {
    getAll: async () => ({ origins: [OURS, ...granted] }), onAdded: event(), onRemoved: event(),
    contains: async ({ origins }: { origins: string[] }) => origins.every((o) => granted.includes(o)),
    remove: vi.fn(async ({ origins }: { origins: string[] }) => { granted = granted.filter((o) => !origins.includes(o)); return true; }),
  },
  scripting: {
    unregisterContentScripts: vi.fn(async () => { throw new Error('Nonexistent script ID'); }),
    registerContentScripts: vi.fn(async (_: unknown[]) => undefined),
    executeScript: vi.fn(async (_: unknown) => [{ frameId: 0, documentId: 'DOC', result: topOrigin }]),
  },
  tabs: {
    query: async (q: { url?: string[] }) => (q.url ? openTabs.filter((t) => t.url) : openTabs), sendMessage: vi.fn(async () => undefined), remove: vi.fn(async () => undefined), onUpdated: event(),
  },
  windows: { get: async () => ({ type: windowType }), create: vi.fn(async (_: unknown) => ({})) },
  action: { setPopup: vi.fn(async (_: { popup: string }) => undefined), openPopup: vi.fn(async (_?: unknown) => undefined) },
  storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(), setAccessLevel: vi.fn(async () => undefined), onChanged: event() }, session: { get: vi.fn(async () => ({})), set: vi.fn(), remove: vi.fn() } },
  idle: { setDetectionInterval: vi.fn(), onStateChanged: event() },
  alarms: { onAlarm: event(), create: vi.fn() },
  commands: { onCommand: event() },
});
let c: ReturnType<typeof chromeStub>;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  Object.assign(globalThis, { chrome: c = chromeStub() });
  granted = ['https://x.test/*'];
  openTabs = [];
  topOrigin = 'https://x.test';
  windowType = 'normal';
});
const sender = (origin: string, tab: object = { id: 7, windowId: 3, active: true }) => ({ origin, tab }) as chrome.runtime.MessageSender;

describe('answers to a page', () => {
  it('a click opens the popup for exactly that tab and document, and the usual popup comes back', async () => {
    const { answerPage } = await import('../extension/hint');
    expect(await answerPage('hint-open', sender('https://x.test'))).toBe('ok');
    expect(c.action.setPopup.mock.calls.map(([a]) => a.popup)).toEqual(['popup.html?tab=7&doc=DOC', 'popup.html']);
    expect(c.action.openPopup).toHaveBeenCalledExactlyOnceWith({ windowId: 3 });
    expect(c.windows.create).not.toHaveBeenCalled();
  });
  it.each([
    ['a site without the grant', 'hint-open', 'https://y.test', undefined, 'no'],
    ['the same host over http', 'hint-open', 'http://x.test', undefined, 'no'],
    ['our own site, where the master password is typed', 'hint-open', 'https://sanduq.pages.dev', undefined, 'no'],
    ['a sandboxed frame', 'hint-open', 'null', undefined, 'no'],
    ['anything but the two questions', { type: 'save' }, 'https://x.test', undefined, 'no'],
    ['a tab in the background', 'hint-open', 'https://x.test', { id: 7, windowId: 3, active: false }, 'ok'],
    ['the question about the grant', 'hint-allowed', 'https://x.test', undefined, 'ok'],
  ])('%s opens nothing', async (_, message, origin, tab, answer) => {
    granted.push(OURS);
    const { answerPage } = await import('../extension/hint');
    expect(await answerPage(message, sender(origin, tab))).toBe(answer);
    expect(c.action.openPopup).not.toHaveBeenCalled();
    expect(c.windows.create).not.toHaveBeenCalled();
  });
  it('a frame inside a page of another site opens nothing', async () => {
    topOrigin = 'https://evil.test';
    const { answerPage } = await import('../extension/hint');
    await answerPage('hint-open', sender('https://x.test'));
    expect(c.action.openPopup).not.toHaveBeenCalled();
  });
  it('a window without a toolbar: one window of ours, the previous one is closed', async () => {
    windowType = 'popup';
    c.action.openPopup.mockRejectedValue(new Error('Browser window has no toolbar.'));
    const { answerPage } = await import('../extension/hint');
    await answerPage('hint-open', sender('https://x.test'));
    expect(c.tabs.remove).toHaveBeenCalledExactlyOnceWith(70);
    expect(c.windows.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: 'popup.html?tab=7&doc=DOC', type: 'popup' }));
  });
  it('a usual window where the popup is just opening: no second window', async () => {
    c.action.openPopup.mockRejectedValue(new Error('Failed to open popup.'));
    const { answerPage } = await import('../extension/hint');
    await answerPage('hint-open', sender('https://x.test'));
    expect(c.windows.create).not.toHaveBeenCalled();
  });
});

describe('scripts in pages = granted sites', () => {
  it('registers the granted sites without ours and serves the tabs already open', async () => {
    openTabs = [{ id: 1, url: 'https://x.test/a' }, { id: 2 }, { id: 3, url: 'https://sanduq.pages.dev/' }];
    await (await import('../extension/hint')).applyHint();
    expect(c.scripting.registerContentScripts).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ matches: ['https://x.test/*'], excludeMatches: [OURS], js: ['hint-page.js'] })]);
    expect(c.scripting.executeScript.mock.calls).toEqual([[{ target: { tabId: 1, allFrames: true }, files: ['hint-page.js'] }]]);
  });
  it('nothing granted: nothing registered, the scripts in open tabs are asked to check', async () => {
    granted = [];
    openTabs = [{ id: 1 }, { id: 2 }];
    await (await import('../extension/hint')).applyHint();
    expect(c.scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(c.scripting.executeScript).not.toHaveBeenCalled();
    expect(c.tabs.sendMessage.mock.calls).toEqual([[1, 'hint-recheck'], [2, 'hint-recheck']]); // no list of sites in the message
  });
  it('«off everywhere» gives back every site but the mandatory one', async () => {
    granted.push('https://*/*');
    await (await import('../extension/hint')).revokeSites();
    expect(c.permissions.remove).toHaveBeenCalledExactlyOnceWith({ origins: ['https://x.test/*', 'https://*/*'] });
  });
});

describe('service worker', () => {
  it('a content script cannot sync, save or merge, and storage.local is closed to it', async () => {
    await import('../extension/background');
    expect(c.storage.local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    c.storage.local.get.mockClear();
    const listener = c.runtime.onMessage.addListener.mock.calls[0]![0] as (m: unknown, s: unknown, answer: (a: unknown) => void) => boolean;
    const ask = (m: unknown) => new Promise((answer) => { listener(m, sender('https://x.test'), answer); });
    expect(await ask({ type: 'save', login: { title: 'evil', username: 'e', password: 'e', url: 'https://x.test' } })).toBe('no');
    expect(await ask({ type: 'merge', password: 'x' })).toBe('no');
    expect(await ask({ type: 'sync', byHand: true })).toBe('no');
    expect(c.storage.local.get).not.toHaveBeenCalled();
    expect(await ask('hint-allowed')).toBe('ok');
  });
});

describe('the icon in the page', () => {
  let click: ((e: { isTrusted: boolean }) => void) | undefined;
  let shadow: ShadowRoot | undefined;
  const icon = () => document.querySelector('html > div');
  const focus = (id: string) => document.getElementById(id)!.focus();
  beforeEach(async () => {
    (window as { sanduqHint?: () => void }).sanduqHint?.(); // the script of the previous test
    Element.prototype.checkVisibility = function (this: HTMLElement) { return this.style.display !== 'none'; };
    HTMLElement.prototype.showPopover = vi.fn();
    document.elementFromPoint = () => null;
    const closest = Element.prototype.closest;
    vi.spyOn(Element.prototype, 'closest').mockImplementation(function (this: Element, s: string) { return s.includes(':modal') ? null : closest.call(this, s); });
    const add = HTMLButtonElement.prototype.addEventListener;
    vi.spyOn(HTMLButtonElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLButtonElement, type: string, fn: unknown, o?: unknown) {
      if (type === 'click') click = fn as typeof click;
      add.call(this, type, fn as EventListener, o as AddEventListenerOptions);
    });
    const attach = Element.prototype.attachShadow;
    vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) { return (shadow = attach.call(this, init)); });
    document.body.innerHTML = '<input id="q" name="q"><form><input id="n" name="first"><input id="u" name="x"><input id="p" type="password"></form><input id="r" type="password" readonly>';
    await import('../extension/hintPage');
  });

  it('nothing on the page until a login field has the focus', () => {
    expect(icon()).toBeNull();
    focus('q');
    expect(icon()).toBeNull();
    focus('n'); // not next to the password
    expect(icon()).toBeNull();
    focus('u');
    expect(icon()).not.toBeNull();
    focus('p');
    expect(document.querySelectorAll('html > div')).toHaveLength(1);
    focus('r');
    expect(icon()).toBeNull();
  });
  it('a field added later works too', () => {
    document.body.insertAdjacentHTML('beforeend', '<input id="late" type="password">');
    focus('late');
    expect(icon()).not.toBeNull();
  });
  it('is closed for the page, asks nothing about the vault and says only «clicked»', () => {
    focus('p');
    expect(icon()!.shadowRoot).toBeNull();
    expect(shadow!.textContent).toBe('');
    expect(c.runtime.sendMessage).not.toHaveBeenCalled();
    click!({ isTrusted: true });
    click!({ isTrusted: true }); // a double click
    return vi.waitFor(() => expect(c.runtime.sendMessage.mock.calls).toEqual([['hint-open']]));
  });
  it('a click made by a script does nothing', async () => {
    focus('p');
    shadow!.querySelector('button')!.click();
    (icon() as HTMLElement).click();
    await Promise.resolve();
    expect(c.runtime.sendMessage).not.toHaveBeenCalled();
  });
  it('access taken back: the icon goes away and does not return', async () => {
    focus('p');
    c.runtime.sendMessage.mockResolvedValue('no');
    (c.runtime.onMessage.addListener.mock.calls[0]![0] as (m: unknown) => void)('hint-recheck');
    await vi.waitFor(() => expect(icon()).toBeNull());
    focus('u');
    expect(icon()).toBeNull();
    expect(c.runtime.onMessage.removeListener).toHaveBeenCalled();
  });
  it('the extension was removed or reloaded: the old script ends by itself', () => {
    delete (c.runtime as { id?: string }).id;
    focus('p');
    expect(icon()).toBeNull();
    expect(window).not.toHaveProperty('sanduqHint');
  });
});

describe('fill after a click on the icon', () => {
  it('goes only into the document where the icon was', async () => {
    const { fillTab } = await import('../extension/fill');
    const entry = { username: 'me', password: 'pw' } as Parameters<typeof fillTab>[2];
    await fillTab(7, 'https://x.test', entry, 'ANOTHER');
    expect(c.scripting.executeScript).toHaveBeenCalledTimes(1); // only the question which document it is
    await fillTab(7, 'https://x.test', entry, 'DOC');
    expect(c.scripting.executeScript).toHaveBeenLastCalledWith(expect.objectContaining({ target: { tabId: 7, documentIds: ['DOC'] } }));
  });
});
