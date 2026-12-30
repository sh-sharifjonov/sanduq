import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron';
import { fetchSiteIcon } from 'sanduq-sync/src/siteIcons';
import { registerGoogleSignIn } from './googleSignIn.js';
import { registerVaultFile } from './vaultFileIpc.js';
import { VaultFileStore } from './vaultFile.js';
import { installAppMenu } from './appMenu.js';
import { WINDOW_MIN, isDark, registerTitleBar, titleBarOptions } from './titleBar.js';
import { APP_HOST, APP_SCHEME, isAppUrl, isSafeExternalUrl, parseHeaders, resolveAppPath } from './policy.js';

// Built web/ (`npm run build -w web`); packaged: electron-builder copies it into the ASAR as web/dist.
const webRoot = app.isPackaged
  ? join(import.meta.dirname, '..', 'web', 'dist')
  : join(import.meta.dirname, '..', '..', 'web', 'dist');

// Dev window/taskbar icon; a packaged exe carries the icon from electron-builder (`icon`).
const windowIcon = app.isPackaged ? undefined : join(import.meta.dirname, '..', '..', 'assets', 'brand', 'export', 'linux', 'sanduq-512.png');

import { attachSecureShell, setupSecureShell, trusted } from './secureShell.js';
import { showWindow } from './tray.js';

// Tray icon: packaged, electron-builder copies it into the ASAR (`files`, icons/).
const trayIcon = app.isPackaged
  ? join(import.meta.dirname, '..', 'icons', 'sanduq-32.png')
  : join(import.meta.dirname, '..', '..', 'assets', 'brand', 'export', 'linux', 'sanduq-32.png');

setupSecureShell(trayIcon);

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function openExternal(url: string): void {
  if (isSafeExternalUrl(url)) void shell.openExternal(url);
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    ...WINDOW_MIN,
    icon: windowIcon,
    ...titleBarOptions(process.platform, isDark()),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      preload: join(import.meta.dirname, 'preload.cjs'),
      additionalArguments: [`--sanduq-version=${app.getVersion()}`],
    },
  });
  attachSecureShell(win);
  void win.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
}

// Applies to every webContents, including any created later.
app.on('web-contents-created', (_event, contents) => {
  const guard = (event: { preventDefault(): void; url: string }): void => {
    if (isAppUrl(event.url)) return;
    event.preventDefault();
    openExternal(event.url);
  };
  contents.on('will-navigate', guard);
  contents.on('will-frame-navigate', guard);
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
});

void app.whenReady().then(() => {
  // CSP etc. come from the same _headers file the web host uses (Vite copies it into dist).
  const headers = parseHeaders(readFileSync(join(webRoot, '_headers'), 'utf8'));

  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppPath(webRoot, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), ...headers } });
  });

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  registerGoogleSignIn();
  registerVaultFile(new VaultFileStore(app.getPath('userData'), app.getPath('documents')));
  // The host is checked again in fetchSiteIcon: only a public site name ever leaves.
  ipcMain.handle('sanduq:site-icon', (e, host: unknown) => {
    if (!trusted(e) || typeof host !== 'string') throw new Error('rejected');
    return fetchSiteIcon(host);
  });
  installAppMenu(); // kept for accelerators; the visible menu is drawn by the page in its title row
  registerTitleBar();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showWindow(); // hidden into the tray
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
