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

// WCAG 2.1 AA for every palette in both themes: text 4.5:1, control borders and the focus ring 3:1.
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lum = (hex: string) => { const [r = 0, g = 0, b = 0] = rgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const INK = '#0e0f0c'; // text on mint
const TEXT: [string, string][] = [
  ...['bg', 'card', 'chip', 'field'].flatMap((on): [string, string][] => [['text', on], ['text2', on], ['muted', on]]),
  ['on-accent', 'accent'], ['on-accent', 'accent-hover'], ['accent-text', 'card'], ['accent-text', 'bg'], ['sel-text', 'sel'], ['sel-text', 'sel-hover'],
  ['ok-text', 'card'], ['danger', 'card'], [INK, 'mint'],
  ...['hero-a', 'hero-b'].flatMap((on): [string, string][] => ['on-hero', 'hero-mute', 'hero-danger', 'hero-warn', 'mint'].map((t) => [t, on])),
];
const SHAPES: [string, string][] = [['border-field', 'card'], ['border-field', 'bg'], ['focus-ring', 'card'], ['focus-ring', 'bg'], ['sel-text', 'sel']];

describe('contrast', () => {
  const PALETTES = ['emerald', 'graphite', 'aurora'];
  it.each(PALETTES.flatMap((p) => ([0, 1] as const).map((i) => [p, i ? 'dark' : 'light', i] as const)))('%s, %s', (palette, _, i) => {
    const side = (v: string) => /^light-dark\((#\w+), (#\w+)\)$/.exec(v)?.[i + 1] ?? v;
    const css = read('../src/theme.css');
    const hero = new Map([...css.slice(css.indexOf('  --hero: ')).matchAll(/(--(?:on-hero|hero-\w+)): (#\w+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
    const own = palette === 'emerald' ? new Map<string, string>() : cssBlock(`:root[data-palette='${palette}'][data-palette]`);
    if (palette !== 'emerald') expect(own.size).toBeGreaterThan(40);
    const vars = new Map([...cssBlock(':root'), ...(i ? cssBlock(":root[data-theme='dark']") : []), ...hero, ...own]);
    const get = (n: string) => (n.startsWith('#') ? n : side(vars.get(`--${n}`) ?? `missing ${n}`));
    const low = [...TEXT.map((p) => [...p, 4.5] as const), ...SHAPES.map((p) => [...p, 3] as const)]
      .map(([a, b, min]) => ({ pair: `${a} on ${b}`, ratio: Number(contrast(get(a), get(b)).toFixed(2)), min })).filter((r) => !(r.ratio >= r.min));
    expect(low).toEqual([]);
  });
});
