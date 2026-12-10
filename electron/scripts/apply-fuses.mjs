// Flips Electron Fuses on a PACKAGED app's electron binary (ADR 0007). Run it from the future packaging step:
//   node scripts/apply-fuses.mjs <path to packaged electron executable>
// Never run it on node_modules/electron (the dev binary): OnlyLoadAppFromAsar would break `npm start`.
import { FuseV1Options, FuseVersion, flipFuses } from '@electron/fuses';

const target = process.argv[2];
if (!target) {
  console.error('usage: apply-fuses.mjs <packaged electron executable>');
  process.exit(1);
}

await flipFuses(target, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.EnableCookieEncryption]: true,
});
console.log('fuses applied');
