// Сравнивает файлы, которые раздаёт сайт, с релизом на GitHub — снаружи страницы, поэтому подменённый код не может
// «показать правильный хэш» (docs/SECURITY.md §4.2). Только встроенные модули Node 20+.
//   node web/scripts/verify-site.mjs                    # https://sanduq.pages.dev с последним релизом
//   node web/scripts/verify-site.mjs --release v3.1.0   # с указанным релизом
//   node web/scripts/verify-site.mjs --dist web/dist    # с собственной сборкой
//   --site https://…                                    # другой адрес
// Код выхода: 0 — совпадает, 1 — отличается, 2 — проверить не удалось.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { HASH_FILE, hashFileText, manifestOf, sha256 } from './build-hash.mjs';

const REPO = 'sh-sharifjonov/sanduq';
const MANIFEST = 'web-SHA256SUMS.txt'; // the asset name in release.yml

async function get(url) {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  return { res, body: Buffer.from(await res.arrayBuffer()) };
}

async function getText(url) {
  const { res, body } = await get(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return body.toString('utf8');
}

export function parseManifest(text) {
  const files = text.trimEnd().split('\n').map((line) => /^([0-9a-f]{64}) {2}(\S.*)$/.exec(line));
  if (files.some((m) => !m)) throw new Error('манифест релиза не разобран');
  return files.map(([, hash, path]) => ({ hash, path }));
}

/** The "/*" block of Cloudflare's _headers: name → value. */
export function parseHeaders(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const start = lines.indexOf('/*');
  const end = lines.findIndex((l, i) => i > start && !/^\s/.test(l));
  const block = start < 0 ? [] : lines.slice(start + 1, end < 0 ? undefined : end);
  if (!block.length) throw new Error('в _headers нет блока /*');
  return block.map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });
}

/** Differences between the site and the expected build; empty = the same files and security headers. */
export async function compareSite(site, manifest, headersText) {
  const origin = new URL(site).origin;
  const expected = parseHeaders(headersText);
  const files = parseManifest(manifest);
  const problems = [];
  if (files.find((f) => f.path === '_headers')?.hash !== sha256(headersText)) problems.push('_headers: не тот файл, что в манифесте');

  const check = async (path, matches) => {
    // The page a user opens is "/"; Pages redirects *.html to extensionless addresses, which must stay on the site.
    const { res, body } = await get(new URL(path === 'index.html' ? '/' : `/${path}`, origin));
    if (new URL(res.url).origin !== origin) return problems.push(`${path}: перенаправление на ${new URL(res.url).origin}`);
    if (!res.ok) return problems.push(`${path}: HTTP ${res.status}`);
    if (!matches(body)) problems.push(`${path}: содержимое отличается`);
    for (const [name, value] of expected) {
      if (res.headers.get(name) !== value) problems.push(`${path}: заголовок ${name} отличается`);
    }
  };
  // _headers is configuration, never served as a file: its effect is checked on every response instead.
  for (const f of files) if (f.path !== '_headers') await check(f.path, (body) => sha256(body) === f.hash);
  await check(HASH_FILE, (body) => body.toString('utf8') === hashFileText(sha256(manifest)));
  return problems;
}

async function expectedBuild({ dist, release }) {
  if (dist) return { name: `сборка ${dist}`, manifest: manifestOf(dist), headers: readFileSync(join(dist, '_headers'), 'utf8') };
  let tag = release;
  if (!tag) {
    const { res } = await get(`https://github.com/${REPO}/releases/latest`); // redirects to …/releases/tag/<tag>
    tag = /\/releases\/tag\/([^/]+)$/.exec(new URL(res.url).pathname)?.[1];
    if (!res.ok || !tag) throw new Error('не удалось узнать последний релиз');
  }
  if (!/^v[\w.-]+$/.test(tag)) throw new Error(`не похоже на тег релиза: ${tag}`);
  return {
    name: `релиз ${tag}`,
    manifest: await getText(`https://github.com/${REPO}/releases/download/${tag}/${MANIFEST}`),
    headers: await getText(`https://raw.githubusercontent.com/${REPO}/${tag}/web/public/_headers`),
  };
}

async function main() {
  const { values } = parseArgs({
    options: { site: { type: 'string', default: 'https://sanduq.pages.dev' }, release: { type: 'string' }, dist: { type: 'string' } },
  });
  const build = await expectedBuild(values);
  console.log(`${build.name}, хэш сборки ${sha256(build.manifest)}`);
  const problems = await compareSite(values.site, build.manifest, build.headers);
  if (!problems.length) return console.log(`${values.site}: файлы и заголовки совпадают`);
  console.log(`${values.site}: ОТЛИЧАЕТСЯ`);
  for (const p of problems) console.log(`  ${p}`);
  console.log('Это ещё не взлом: сайт мог быть собран из более нового коммита main. Соберите этот коммит и сравните с --dist (web/README.md).');
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((e) => {
    console.error(`Проверить не удалось: ${e.message}${e.cause?.message ? ` (${e.cause.message})` : ''}`);
    process.exitCode = 2;
  });
}
