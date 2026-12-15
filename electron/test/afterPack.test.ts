import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build hook
import { resourcesDir } from '../scripts/afterPack.mjs';

const ctx = (electronPlatformName: string) =>
  ({ electronPlatformName, appOutDir: 'out', packager: { appInfo: { productFilename: 'Sanduq' } } });

describe('afterPack resources dir (= process.resourcesPath of the packed app)', () => {
  it('macOS: inside the .app bundle', () => {
    expect(resourcesDir(ctx('darwin'))).toBe(join('out', 'Sanduq.app', 'Contents', 'Resources'));
  });
  it('Windows and Linux: resources next to the executable', () => {
    expect(resourcesDir(ctx('win32'))).toBe(join('out', 'resources'));
    expect(resourcesDir(ctx('linux'))).toBe(join('out', 'resources'));
  });
});
