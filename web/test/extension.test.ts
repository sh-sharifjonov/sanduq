// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { onPage, siteOf, type FillTask, type PageLogin } from '../extension/fill';
import { manifest } from '../extension/manifest';
import { matchesSite } from '../extension/match';

describe('matchesSite', () => {
  it.each([
    ['https://github.com/login', 'https://github.com'],
    ['github.com', 'https://github.com'],
    ['https://www.github.com', 'https://gist.github.com'],
    ['http://192.168.1.1', 'http://192.168.1.1'],
    ['http://old.example', 'https://old.example'],
    ['http://localhost:3000/x', 'http://localhost:3000'],
  ])('%s fits %s', (saved, page) => expect(matchesSite(saved, page)).toBe(true));

  it.each([
    ['https://github.com', 'https://github.com.evil.com'],
    ['https://github.com', 'https://evilgithub.com'],
    ['https://accounts.example.com', 'https://example.com'],
    ['https://github.com', 'http://github.com'], // downgrade: anyone on the network could serve this page
    ['github.com', 'http://github.com'],
    ['http://localhost:3000', 'http://localhost:8080'],
    ['com', 'https://evil.com'],
    ['', 'https://github.com'],
    ['javascript:alert(1)', 'https://github.com'],
    ['not a url', 'https://github.com'],
  ])('%s does not fit %s', (saved, page) => expect(matchesSite(saved, page)).toBe(false));
});

const fillPage = (username: string, password: string, code: string, isNew = false) => onPage({ username, password, code, isNew } satisfies FillTask);

describe('onPage', () => {
  const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
  beforeEach(() => {
    // jsdom has no layout: an inline display:none is all these tests need.
    Element.prototype.checkVisibility = function (this: HTMLElement) { return this.style.display !== 'none'; };
  });

  it('fills the login before the password in the same form and tells the page', () => {
    document.body.innerHTML = '<input id="q"><form><input id="u"><input id="h" type="password" style="display:none"><input id="p" type="password"></form>';
    const events: string[] = [];
    document.body.addEventListener('input', (e) => events.push((e.target as Element).id));
    expect(fillPage('me', 'secret', '')).toBe(true);
    expect([value('q'), value('u'), value('h'), value('p')]).toEqual(['', 'me', '', 'secret']);
    expect(events).toEqual(['u', 'p']);
  });
  it('change-password form: only the current password', () => {
    document.body.innerHTML = '<form><input id="n" type="password" autocomplete="new-password"><input id="c" type="password" autocomplete="current-password"></form>';
    fillPage('me', 'secret', '');
    expect([value('n'), value('c')]).toEqual(['', 'secret']);
  });
  it('two steps: the login alone, then the one-time code', () => {
    document.body.innerHTML = '<input id="s" type="search"><input id="e" type="email">';
    expect(fillPage('me', 'secret', '123456')).toBe(true);
    expect([value('s'), value('e')]).toEqual(['', 'me']);
    document.body.innerHTML = '<input id="o" autocomplete="one-time-code">';
    fillPage('me', 'secret', '123456');
    expect(value('o')).toBe('123456');
  });
  it('nothing to fill: false, and an unrelated field stays empty', () => {
    document.body.innerHTML = '<input id="q" name="q">';
    expect(fillPage('me', 'secret', '')).toBe(false);
    expect(value('q')).toBe('');
  });
});

describe('onPage: saving', () => {
  const read = () => onPage(null) as PageLogin;
  const set = (values: Record<string, string>) => { for (const [id, v] of Object.entries(values)) (document.getElementById(id) as HTMLInputElement).value = v; };

  it('reads what was typed: sign-up with a repeated password', () => {
    document.body.innerHTML = '<input id="q"><form><input id="n"><input id="e" type="email"><input id="p" type="password"><input id="r" type="password"></form>';
    set({ q: 'search', n: 'Name', e: ' me@x.test ', p: 'secret', r: 'secret' });
    expect(read()).toEqual({ username: 'me@x.test', password: 'secret' });
  });
  it('change-password form: the new one, not the current one', () => {
    document.body.innerHTML = '<form><input id="c" type="password"><input id="n" type="password"><input id="r" type="password"></form>';
    set({ c: 'old', n: 'new', r: 'new' });
    expect(read().password).toBe('new');
  });
  it('nothing typed: empty strings', () => {
    document.body.innerHTML = '<p>text</p>';
    expect(read()).toEqual({ username: '', password: '' });
  });
  it('a generated password goes into «new» and «repeat», never into «current»', () => {
    document.body.innerHTML = '<form><input id="c" type="password"><input id="n" type="password"><input id="r" type="password"></form>';
    fillPage('me', 'gen', '', true);
    const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
    expect([v('c'), v('n'), v('r')]).toEqual(['', 'gen', 'gen']);
    document.body.innerHTML = '<form><input id="u"><input id="n" type="password"><input id="r" type="password"></form>';
    fillPage('me', 'gen', '', true);
    expect([v('u'), v('n'), v('r')]).toEqual(['me', 'gen', 'gen']);
  });
});

it.each([
  ['https://x.test:8443/a?b#c', 'https://x.test:8443'],
  ['chrome://extensions', null],
  ['file:///C:/a.html', null],
  [undefined, null], // the browser gave no access to the tab
])('siteOf %s', (url, origin) => expect(siteOf({ url } as chrome.tabs.Tab)).toBe(origin));

describe('manifest (ADR 0011, 0015)', () => {
  it('keys that Edge and Chrome do not use themselves (Ctrl+Shift+L was silently dropped by Edge)', () =>
    expect(manifest('1').commands.fill.suggested_key.default).toBe('Ctrl+Shift+X'));
  const m = manifest('1.2.3');
  it('asks for no site but our own sign-in callback', () => {
    expect(m.permissions).toEqual(['activeTab', 'scripting', 'storage', 'idle', 'alarms', 'offscreen', 'clipboardWrite']);
    expect(m.host_permissions).toEqual(['https://sanduq.pages.dev/*']);
    expect(m.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']); // ADR 0015: only the user grants them, never the installation
    expect(m).not.toHaveProperty('optional_permissions');
    expect(m).not.toHaveProperty('content_scripts');
    expect(m).not.toHaveProperty('externally_connectable');
    expect(m).not.toHaveProperty('web_accessible_resources');
  });
  it('keeps the network rule of the site', () => {
    expect(m.content_security_policy.extension_pages).toContain('connect-src https://www.googleapis.com https://oauth2.googleapis.com;');
    expect(m.content_security_policy.extension_pages).toContain("script-src 'self' 'wasm-unsafe-eval';");
  });
});
