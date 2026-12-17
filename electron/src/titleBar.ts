import { BrowserWindow, ipcMain, nativeTheme, type BrowserWindowConstructorOptions } from 'electron';
import { isAppUrl } from './policy.js';

// Hidden title bar (design 2.0: the app draws its own title row). Windows/Linux get native minimize/maximize/close on the
// RIGHT via titleBarOverlay (snap layouts keep working); macOS keeps traffic lights on the left.
export const OVERLAY_CHANNEL = 'sanduq:chrome:overlay';
export const DEFAULT_TITLE_HEIGHT = 52;

export interface Overlay { color: string; symbolColor: string; height: number }

const HEX = /^#[0-9a-fA-F]{6}$/;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Validates untrusted renderer input: two #rrggbb colours and a sane height; null if malformed. */
export function parseOverlay(raw: unknown): Overlay | null {
  if (!isRec(raw)) return null;
  const { color, symbolColor, height } = raw;
  if (typeof color !== 'string' || !HEX.test(color) || typeof symbolColor !== 'string' || !HEX.test(symbolColor)) return null;
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 24 || height > 80) return null;
  return { color, symbolColor, height };
}

/** Tokens of theme.css (`chrome` / `text`), used until the page reports the real ones. */
export function initialOverlay(dark: boolean): Overlay {
  return dark
    ? { color: '#2a2a2d', symbolColor: '#f5f5f7', height: DEFAULT_TITLE_HEIGHT }
    : { color: '#f6f6f7', symbolColor: '#1d1d1f', height: DEFAULT_TITLE_HEIGHT };
}

/** The desktop never reaches the phone layout: the web UI keeps its sidebar from 960 px (web/src/main/design2.css). */
export const WINDOW_MIN = { minWidth: 960, minHeight: 640 } as const;

export function titleBarOptions(platform: NodeJS.Platform, dark: boolean): BrowserWindowConstructorOptions {
  if (platform === 'darwin') return { titleBarStyle: 'hiddenInset', backgroundColor: initialOverlay(dark).color };
  const o = initialOverlay(dark);
  return { titleBarStyle: 'hidden', titleBarOverlay: o, backgroundColor: o.color };
}

export function registerTitleBar(): void {
  ipcMain.on(OVERLAY_CHANNEL, (event, raw: unknown) => {
    if (process.platform === 'darwin') return;
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !isAppUrl(event.senderFrame.url)) return;
    const overlay = parseOverlay(raw);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (overlay && win && !win.isDestroyed()) win.setTitleBarOverlay(overlay);
  });
}

export const isDark = (): boolean => nativeTheme.shouldUseDarkColors;
