import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAppUrl, isSafeExternalUrl, parseHeaders, resolveAppPath } from '../src/policy.js';

const root = resolve('/srv/dist');

describe('resolveAppPath', () => {
  it('maps files and directories inside root', () => {
    expect(resolveAppPath(root, 'app://sanduq/assets/a.js')).toBe(resolve(root, 'assets/a.js'));
    expect(resolveAppPath(root, 'app://sanduq/')).toBe(resolve(root, 'index.html'));
    expect(resolveAppPath(root, 'app://sanduq/index.html?x=1#y')).toBe(resolve(root, 'index.html'));
  });
  it.each([
    'app://sanduq/../secret',
    'app://sanduq/%2e%2e/secret',
    'app://sanduq/%2E%2E%2Fsecret',
    'app://sanduq/assets/..%2f..%2fsecret',
    'app://sanduq/..%5csecret',
    'app://sanduq/a%00b',
    'app://sanduq/%zz',
    'app://sanduq/%2fetc%2fpasswd',
    'app://evil/index.html',
    'https://sanduq/index.html',
    'file:///etc/passwd',
    'not a url',
  ])('rejects %s', (url) => {
    const out = resolveAppPath(root, url);
    // Either refused, or (for URL-normalised forms) still confined to root.
    if (out !== null) expect(out.startsWith(root)).toBe(true);
  });
  it.each(['app://sanduq/..%5csecret', 'app://sanduq/a%00b', 'app://sanduq/%zz', 'app://sanduq/assets/..%2f..%2fsecret', 'app://evil/x'])(
    'returns null for %s',
    (url) => expect(resolveAppPath(root, url)).toBeNull(),
  );
  it('keeps absolute-looking paths inside root', () => {
    expect(resolveAppPath(root, 'app://sanduq//etc/passwd')).toBe(resolve(root, 'etc/passwd'));
    // WHATWG URL already folds %2e%2e into dot-segments, so this lands on root/secret, not above it.
    expect(resolveAppPath(root, 'app://sanduq/%2e%2e/secret')).toBe(resolve(root, 'secret'));
    expect(resolveAppPath(root, 'app://sanduq/%2fetc%2fpasswd')).toBe(resolve(root, 'etc/passwd'));
    expect(resolveAppPath(root, 'app://sanduq/C:/Windows/win.ini')?.startsWith(root)).toBe(true);
  });
});

describe('isSafeExternalUrl', () => {
  it('allows only http and https', () => {
    expect(isSafeExternalUrl('https://example.com/a')).toBe(true);
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    for (const u of ['file:///c:/x', 'javascript:alert(1)', 'ms-msdt:foo', 'app://sanduq/', 'data:text/html,x', 'x', '']) {
      expect(isSafeExternalUrl(u)).toBe(false);
    }
  });
});

describe('isAppUrl', () => {
  it('accepts only app://sanduq', () => {
    expect(isAppUrl('app://sanduq/index.html')).toBe(true);
    expect(isAppUrl('app://other/index.html')).toBe(false);
    expect(isAppUrl('https://sanduq/')).toBe(false);
  });
});

describe('parseHeaders', () => {
  const text = readFileSync(new URL('../../web/public/_headers', import.meta.url), 'utf8');
  it('serves the exact CSP line from web/public/_headers', () => {
    const line = /^\s+Content-Security-Policy:\s*(.+)$/m.exec(text)?.[1]?.trim();
    expect(line).toBeTruthy();
    expect(parseHeaders(text)['Content-Security-Policy']).toBe(line);
  });
  it('keeps other security headers and drops HSTS', () => {
    const h = parseHeaders(text);
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('no-referrer');
    expect(h['Strict-Transport-Security']).toBeUndefined();
  });
});
