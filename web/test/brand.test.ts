import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const paths = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);

it('one app icon everywhere: favicon, mobile icon files and the mark inside the mobile app', () => {
  const icon = read('assets/brand/sanduq-icon-4.svg');
  expect(read('web/public/favicon.svg')).toBe(icon);
  expect(paths(icon)).toHaveLength(2);
  for (const file of ['icon', 'adaptive', 'glyph']) expect(paths(read(`mobile/app/assets/icon/${file}.svg`))).toEqual(paths(icon));
  const mobile = read('mobile/app/src/ui/Brand.tsx');
  for (const d of paths(icon)) expect(mobile).toContain(d);
});
