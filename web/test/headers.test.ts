import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Parses the "/*" block of Cloudflare's _headers into name -> value.
function readHeaders(): Map<string, string> {
  const text = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const headers = new Map<string, string>();
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (!raw.startsWith(' ') && !raw.startsWith('\t')) {
      inBlock = line === '/*';
      continue;
    }
    if (!inBlock) continue;
    const colon = line.indexOf(':');
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
}

function csp(): Map<string, string[]> {
  const value = readHeaders().get('content-security-policy') ?? '';
  return new Map(
    value
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...sources]) => [name ?? '', sources]),
  );
}

describe('_headers', () => {
  it('has the ADR 0007 CSP directives exactly', () => {
    const policy = csp();
    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(policy.get('connect-src')).toEqual(['https://www.googleapis.com', 'https://oauth2.googleapis.com']);
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
  });

  it('has the static-app hardening directives', () => {
    const policy = csp();
    expect(policy.get('style-src')).toEqual(["'self'"]);
    expect(policy.get('img-src')).toEqual(["'self'", 'data:']);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(policy.get('base-uri')).toEqual(["'none'"]);
    expect(policy.get('form-action')).toEqual(["'none'"]);
  });

  it('has exactly the reviewed set of directives (a new one must update this test)', () => {
    expect([...csp().keys()].sort()).toEqual(
      [
        'base-uri',
        'connect-src',
        'default-src',
        'form-action',
        'frame-ancestors',
        'img-src',
        'object-src',
        'script-src',
        'style-src',
      ].sort(),
    );
  });

  it('never loosens the CSP', () => {
    const keywords = new Set(["'self'", "'none'", "'wasm-unsafe-eval'"]);
    const hosts = new Set(['https://www.googleapis.com', 'https://oauth2.googleapis.com']);
    for (const [directive, sources] of csp()) {
      for (const source of sources) {
        const where = `${directive} ${source}`;
        expect(source, where).not.toContain('*');
        expect(["'unsafe-inline'", "'unsafe-eval'", 'blob:'], where).not.toContain(source);
        if (source === 'data:') {
          expect(directive, where).toBe('img-src');
          continue;
        }
        expect(keywords.has(source) || hosts.has(source), where).toBe(true);
        if (hosts.has(source)) expect(directive, where).toBe('connect-src');
      }
    }
  });

  it('has HSTS, nosniff, no-referrer and a deny-by-default Permissions-Policy', () => {
    const h = readHeaders();
    // Short and domain-only until the custom domain is final (HSTS cannot be revoked from browsers).
    expect(h.get('strict-transport-security')).toBe('max-age=86400');
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('referrer-policy')).toBe('no-referrer');
    const permissions = h.get('permissions-policy') ?? '';
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(permissions).toContain(`${feature}=()`);
    }
    expect(permissions).not.toContain('clipboard-write=()');
  });
});
