// Tray icon and start at login (Settings → Общие). The window button hides into the tray when the page asks for it.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import { autostartFile, desktopEntry } from './autostart.js';

let tray: Tray | null = null; // kept: a collected Tray disappears from the tray

export function showWindow(): void {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function installTray(icon: string, lock: () => void): void {
  let img = nativeImage.createFromPath(icon);
  if (process.platform === 'darwin') img = img.resize({ width: 16, height: 16 }); // menu bar size
  tray = new Tray(img);
  tray.setToolTip('Sanduq');
  // The app is Russian-only (web/src/strings.ts); these three labels live here because the page may be hidden.
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Открыть Sanduq', click: showWindow },
    { label: 'Заблокировать', click: lock },
    { type: 'separator' },
    { label: 'Выйти', click: () => app.quit() },
  ]));
  tray.on('click', showWindow);
}

export function autostartOn(): boolean {
  if (process.platform === 'linux') return existsSync(autostartFile(process.env, homedir()));
  return app.getLoginItemSettings().openAtLogin;
}

export function setAutostart(on: boolean): void {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: on });
  const file = autostartFile(process.env, homedir());
  if (!on) return rmSync(file, { force: true });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, desktopEntry(process.env.APPIMAGE || process.execPath)); // AppImage: the image, not its mount
}
