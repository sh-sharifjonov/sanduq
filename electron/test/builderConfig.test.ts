import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs config
import config from '../electron-builder.config.mjs';

describe('electron-builder config', () => {
  it('packs into ASAR with integrity + only-load-from-asar fuses, no publish/auto-update', () => {
    expect(config.asar).toBe(true);
    expect(config.publish).toBeNull();
    expect(config.electronFuses).toMatchObject({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true,
    });
  });
  it('builds an NSIS installer for x64 and arm64', () => {
    expect(config.win.target).toEqual([{ target: 'nsis', arch: ['x64', 'arm64'] }]);
  });
  it('Linux: .deb (AppArmor profile for the sandbox on Ubuntu 24+) and AppImage, x64 and arm64', () => {
    expect(config.linux.target).toEqual([{ target: 'deb', arch: ['x64', 'arm64'] }, { target: 'AppImage', arch: ['x64', 'arm64'] }]);  });
  it('macOS: .dmg for arm64 and x64, ad-hoc signed without hardened runtime (no Apple Developer ID yet)', () => {
    expect(config.mac.target).toEqual([{ target: 'dmg', arch: ['arm64', 'x64'] }]);
    expect(config.mac).toMatchObject({ identity: '-', hardenedRuntime: false, notarize: false });
  });
  it('uses the new brand icon: a PNG of at least 256 px (builder makes the .ico from it)', () => {
    const file = resolve(import.meta.dirname, '..', config.icon as string);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(256); // IHDR width
    expect(file).toContain('brand');
  });
});
