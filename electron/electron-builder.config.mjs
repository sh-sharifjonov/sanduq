// Windows installer (NSIS), UNSIGNED, no auto-update (no `publish`, no electron-updater). ADR 0007.
// Signing (Azure Trusted Signing or a certificate) will plug in under `win` — see ROADMAP D1; until then SmartScreen warns.
// `npm run dist -w electron` builds x64+arm64; CI passes `-- --x64` only.
export default {
  appId: 'app.sanduq.desktop',
  productName: 'Sanduq',
  directories: { output: 'release' },
  asar: true,
  // New brand (assets/brand); electron-builder turns a PNG >= 256 px into the Windows .ico for the exe and the installer.
  icon: '../assets/brand/export/linux/sanduq-512.png',
  publish: null,
  // Chromium's own UI strings (context menu, form validation): ru + en-US fallback instead of 55 locales (-48 MB unpacked).
  // The app's strings are ours (web/src/strings.ts) and do not depend on this.
  electronLanguages: ['ru', 'en-US'],
  // web/dist is copied into the ASAR; main.ts reads it from <asar>/web/dist when packaged.
  files: ['dist/**', 'package.json', { from: '../web/dist', to: 'web/dist' }, { from: '../assets/brand/export/linux', to: 'icons', filter: ['sanduq-32.png'] }],
  win: { target: [{ target: 'nsis', arch: ['x64', 'arm64'] }], artifactName: 'Sanduq-Setup-${version}-${arch}.${ext}' },
  // Linux (L1): .deb installs electron-builder's AppArmor profile, so Chromium's sandbox works on Ubuntu 24+;
  // AppImage cannot, there it needs unprivileged user namespaces (other distros). Never ship --no-sandbox.
  linux: {
    target: [{ target: 'deb', arch: ['x64', 'arm64'] }, { target: 'AppImage', arch: ['x64', 'arm64'] }],
    executableName: 'sanduq',
    syncDesktopName: true, // WM_CLASS = desktopName (package.json), so the window groups with its .desktop entry
    category: 'Utility',
    synopsis: 'Zero-knowledge password manager',
    description: 'Sanduq: a password manager whose encrypted vault lives in your Google Drive.',
    maintainer: 'Sanduq <156634706+sh-sharifjonov@users.noreply.github.com>',
    artifactName: 'Sanduq-${version}-${arch}.${ext}',
  },
  // macOS (L1) without an Apple Developer account: ad-hoc signature ('-') so the arm64 build is not "damaged" after
  // packing; Gatekeeper still asks the user to allow it once (no notarization). Hardened runtime is only needed for
  // notarization and, ad-hoc, breaks library validation. With a Developer ID: identity from CSC_LINK, hardenedRuntime + notarize.
  mac: {
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }],
    category: 'public.app-category.utilities',
    identity: '-',
    hardenedRuntime: false,
    notarize: false,
    artifactName: 'Sanduq-${version}-mac-${arch}.${ext}',
  },
  // One installer per arch, no combined x64+arm64 one (it doubles the size).
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, buildUniversalInstaller: false },
  // The only Fuse set; applied by electron-builder after ASAR integrity is embedded.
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
