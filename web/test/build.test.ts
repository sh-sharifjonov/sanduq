import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), 'sanduq-web-'));

// Origins that may appear as plain strings in the bundle without being loaded:
// CSP-allowed API hosts, XML namespaces, React's error-decoder link, and the project's own GitHub link (Help → About; a link, never fetched).
const allowedHosts = new Set(['www.googleapis.com', 'oauth2.googleapis.com', 'accounts.google.com', 'www.w3.org', 'react.dev', 'github.com', 'sanduq.pages.dev']);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

beforeAll(async () => {
  // Vitest sets NODE_ENV=test, which would make Vite bundle React's dev build; check what ships.
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ root: webRoot, mode: 'production', logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  }
}, 120_000);

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

describe('vite build output', () => {
  it('ships _headers', () => {
    expect(readFileSync(join(outDir, '_headers'), 'utf8')).toContain('Content-Security-Policy:');
  });

  it('index.html has no inline scripts, inline styles or external references', () => {
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scripts) {
      expect(attrs).toMatch(/\bsrc="\/assets\//);
      expect(body?.trim()).toBe('');
    }
    expect(html).not.toMatch(/<style\b/);
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    for (const [, url] of html.matchAll(/\b(?:src|href)="([^"]*)"/g)) {
      expect(url).toMatch(/^\/(?!\/)/);
    }
  });

  it('assets reference no external origins', () => {
    const offenders: string[] = [];
    // privacy.html is a document with plain outbound links (Google policy, Cloudflare); privacy.test.ts checks it loads nothing third-party.
    for (const file of files(outDir).filter((f) => /\.(html|js|css|svg)$/.test(f) && !f.endsWith('privacy.html'))) {
      const text = readFileSync(file, 'utf8');
      for (const [, host] of text.matchAll(/(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
        if (host && !allowedHosts.has(host.toLowerCase())) offenders.push(`${file}: ${host}`);
      }
      if (/@import\s/.test(text) || /url\(\s*['"]?(?:https?:)?\/\//.test(text)) offenders.push(`${file}: remote CSS`);
    }
    expect(offenders).toEqual([]);
  });
});
