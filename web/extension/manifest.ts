export const SITE_ORIGIN = 'https://sanduq.pages.dev';

/** Permissions are the contract of ADR 0011 and 0015 (checked by web/test/extension.test.ts): no access to sites, only the tab the user acts on. */
export const manifest = (version: string) => ({
  manifest_version: 3,
  name: 'Sanduq — менеджер паролей',
  short_name: 'Sanduq',
  description: 'Заполняет и сохраняет логины и пароли в вашем хранилище Sanduq в Google Drive.',
  version,
  minimum_chrome_version: '127', // action.openPopup() without a policy
  icons: { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png', 128: 'icon-128.png' },
  action: { default_popup: 'popup.html', default_title: 'Sanduq' },
  background: { service_worker: 'background.js', type: 'module' },
  permissions: ['activeTab', 'scripting', 'storage', 'idle', 'alarms', 'offscreen', 'clipboardWrite'],
  // Only to read the answer of the Google sign-in from our own callback page.
  host_permissions: [`${SITE_ORIGIN}/*`],
  // Granted by the user site by site, for the icon in login fields (hint.ts). Nothing is asked at install or update.
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  commands: {
    fill: {
      // Not Ctrl+Shift+L: Edge uses it itself and silently leaves the command without keys.
      suggested_key: { default: 'Ctrl+Shift+X', mac: 'Command+Shift+X' },
      description: 'Заполнить логин и пароль на странице',
    },
  },
  content_security_policy: {
    // Same policy as the site (web/public/_headers): the only network peers are Google's.
    extension_pages: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src https://www.googleapis.com https://oauth2.googleapis.com; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  },
});
