import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script
import { hashFileText, manifestOf, sha256 } from '../scripts/build-hash.mjs';
// @ts-expect-error plain .mjs script
import { compareSite, parseManifest } from '../scripts/verify-site.mjs';

const HEADERS = "# comment\n/*\n  Content-Security-Policy: default-src 'self'\n  X-Content-Type-Options: nosniff\n";

// A stand-in for Cloudflare Pages: "/" is index.html, *.html redirects to the extensionless address.
let dir: string, server: Server, site: string, manifest: string;
let csp: string, served: Record<string, string>, redirectTo: string | undefined;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sanduq-site-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, '_headers'), HEADERS);
  writeFileSync(join(dir, 'index.html'), '<p>vault</p>');
  writeFileSync(join(dir, 'privacy.html'), '<p>privacy</p>');
  writeFileSync(join(dir, 'assets', 'main.js'), 'run()');
  manifest = manifestOf(dir);
  csp = "default-src 'self'";
  redirectTo = undefined;
  served = { '/': '<p>vault</p>', '/privacy': '<p>privacy</p>', '/assets/main.js': 'run()', '/assets/build-hash.js': hashFileText(sha256(manifest)) };
  server = createServer((req, res) => {
    const url = req.url!;
    if (url.endsWith('.html')) return void res.writeHead(308, { Location: redirectTo ?? url.slice(0, -5) }).end();
    const body = served[url];
    res.writeHead(body === undefined ? 404 : 200, { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' }).end(body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const compare = (): Promise<string[]> => compareSite(site, manifest, readFileSync(join(dir, '_headers'), 'utf8'));

describe('verify-site.mjs', () => {
  it('the same files and headers: no differences', async () => expect(await compare()).toEqual([]));

  it('a changed file is found even when the site still shows the right hash', async () => {
    served['/assets/main.js'] = 'steal()';
    expect(await compare()).toEqual(['assets/main.js: содержимое отличается']);
  });

  it('a missing file, a wrong shown hash and a weakened CSP are found', async () => {
    delete served['/privacy'];
    served['/assets/build-hash.js'] = hashFileText('0'.repeat(64));
    csp = "default-src *";
    const problems = await compare();
    expect(problems).toContain('privacy.html: HTTP 404');
    expect(problems).toContain('assets/build-hash.js: содержимое отличается');
    expect(problems).toContain('index.html: заголовок Content-Security-Policy отличается');
  });

  it('a redirect to another origin is a difference', async () => {
    redirectTo = `${site.replace('127.0.0.1', 'localhost')}/privacy`;
    expect((await compare())[0]).toMatch(/^privacy\.html: перенаправление на http:\/\/localhost/);
  });

  it('a _headers file that is not the one in the manifest is rejected', async () => {
    expect(await compareSite(site, manifest, `${HEADERS}\n`)).toContain('_headers: не тот файл, что в манифесте');
  });

  it('a manifest that is not in sha256sum format is an error', () => {
    expect(() => parseManifest('<html>Not found</html>')).toThrow();
  });
});
