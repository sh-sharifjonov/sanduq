import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tokens changed by docs/UI.md §6.3 (accepted 2026-12-10); theme.css must carry the §1 values in every theme block.
const CHANGED = ['ok', 'danger', 'borderField', 'focusRing'];

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();

// §1 "Цветовые токены" table -> token -> [light, dark]. A row may list "a / b" names with "x / y" values per theme.
function uiTokens(): Map<string, [string, string]> {
  const md = read('../../docs/UI.md');
  const table = md.slice(md.indexOf('### Цветовые токены'), md.indexOf('## 2.'));
  const ticks = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
  const tokens = new Map<string, [string, string]>();
  for (const row of table.split('\n').filter((l) => l.startsWith('| `'))) {
    const [, names = '', light = '', dark = ''] = row.split('|');
    ticks(names).forEach((name, i) => tokens.set(name, [ticks(light)[i] ?? '', ticks(dark)[i] ?? '']));
  }
  return tokens;
}

function cssBlock(selector: string): Map<string, string> {
  const css = read('../src/theme.css');
  const body = css.slice(css.indexOf(`${selector} {`)).match(/\{([^}]*)\}/)?.[1] ?? '';
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
}

describe('theme.css matches docs/UI.md §1', () => {
  const ui = uiTokens();
  const blocks: [string, Map<string, string>, 0 | 1][] = [
    ['light (:root)', cssBlock(':root'), 0],
    ['dark (system)', cssBlock(":root:not([data-theme='light'])"), 1],
    ['dark (forced)', cssBlock(":root[data-theme='dark']"), 1],
  ];

  it.each(CHANGED)('%s is in the §1 table', (token) => {
    expect(ui.get(token)?.every((v) => v.startsWith('#') || v.startsWith('rgba'))).toBe(true);
  });

  describe.each(blocks)('%s', (_, vars, theme) => {
    it.each(CHANGED)('%s', (token) => {
      const name = `--${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      expect(norm(vars.get(name) ?? 'missing')).toBe(norm(ui.get(token)?.[theme] ?? ''));
    });
  });
});
