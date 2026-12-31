// Build hash of the web vault = SHA-256 of the manifest: one "<sha256>  <path>" line per file of dist/, sorted by path
// (the `sha256sum` format). The hash itself is served as /assets/build-hash.js — the only file the manifest leaves out.
// Used by vite.config.ts, release.yml and verify-site.mjs. CLI: node web/scripts/build-hash.mjs web/dist > web-SHA256SUMS.txt
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HASH_FILE = 'assets/build-hash.js';

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export const hashFileText = (hash) => `globalThis.sanduqBuildHash="${hash}";\n`;

function paths(dir, prefix = '') {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? paths(dir, `${prefix}${e.name}/`) : [prefix + e.name]);
}

export function manifestOf(dir) {
  // Default sort compares code units: the same order on every OS and locale.
  return paths(dir).filter((p) => p !== HASH_FILE).sort()
    .map((p) => `${sha256(readFileSync(join(dir, p)))}  ${p}\n`).join('');
}

/** Vite plugin: index.html loads HASH_FILE, which is written last, when every other file is final. */
export function buildHashPlugin() {
  let outDir = '';
  return {
    name: 'sanduq-build-hash',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    transformIndexHtml: (_html, ctx) =>
      ctx.path === '/index.html' ? [{ tag: 'script', attrs: { defer: true, src: `/${HASH_FILE}` }, injectTo: 'head' }] : [],
    writeBundle: { order: 'post', sequential: true, handler() { writeFileSync(join(outDir, HASH_FILE), hashFileText(sha256(manifestOf(outDir)))); } },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('usage: node build-hash.mjs <dist>'); process.exit(2); }
  process.stdout.write(manifestOf(process.argv[2]));
}
