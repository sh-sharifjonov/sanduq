// Windows installer (NSIS), UNSIGNED, no auto-update (no `publish`, no electron-updater). ADR 0007.
// Signing (Azure Trusted Signing or a certificate) will plug in under `win` — see ROADMAP D1; until then SmartScreen warns.
// `npm run dist -w electron` builds x64+arm64; CI passes `-- --x64` only.
export default {
  appId: 'app.sanduq.desktop',
  productName: 'Sanduq',
  directories: { output: 'release' },
  asar: true,
  publish: null,
  // web/dist is copied into the ASAR; main.ts reads it from <asar>/web/dist when packaged.
  files: ['dist/**', 'package.json', { from: '../web/dist', to: 'web/dist' }],
  win: { target: [{ target: 'nsis', arch: ['x64', 'arm64'] }], artifactName: 'Sanduq-Setup-${version}-${arch}.${ext}' },
  // One installer per arch, no combined x64+arm64 one (it doubles the size).
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, buildUniversalInstaller: false },
  // Same set as scripts/apply-fuses.mjs (manual use); applied by electron-builder after ASAR integrity is embedded.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    enableCookieEncryption: true,
  },
  afterPack: './scripts/afterPack.mjs',
};
