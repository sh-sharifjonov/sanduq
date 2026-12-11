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
});
