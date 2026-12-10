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

  it('never loosens the CSP', () => {
    const all = [...csp().values()].flat();
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", '*', 'http:', 'https:', 'blob:']) {
      expect(all).not.toContain(bad);
    }
  });

  it('has HSTS, nosniff, no-referrer and a deny-by-default Permissions-Policy', () => {
    const h = readHeaders();
    const hsts = h.get('strict-transport-security') ?? '';
    expect(Number(/max-age=(\d+)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31536000);
    expect(hsts).toContain('includeSubDomains');
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('referrer-policy')).toBe('no-referrer');
    const permissions = h.get('permissions-policy') ?? '';
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(permissions).toContain(`${feature}=()`);
    }
    expect(permissions).not.toContain('clipboard-write=()');
  });
});
