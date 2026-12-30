// Electron shell API (electron/src/preload.cts). Absent in a browser. Read at call time, never cached.
import type { IconLoader } from 'sanduq-sync/src/siteIcons';

export type DesktopLockReason = 'screen' | 'sleep' | 'minimize' | 'close';

export interface DesktopSecure {
  copy(text: string, kind: 'password' | 'login' | 'url', clearSec?: number): Promise<void>;
  clear(): Promise<void>;
  quit(): Promise<void>;
  /** Close with an unsaved draft: the page asks the user, so main must not force-quit meanwhile. */
  closePending(): Promise<void>;
  /** The user chose «Остаться»: main forgets the close attempt. */
  closeCancel(): Promise<void>;
  onLock(cb: (reason: string) => void): () => void;
  /** Field context menu: main cuts/copies/pastes in the focused field; the clipboard text never reaches the page. */
  edit?(cmd: 'cut' | 'copy' | 'paste' | 'selectAll'): Promise<void>;
  /** The window button hides into the tray instead of quitting (setting «Сворачивать в трей при закрытии»). */
  setCloseToTray?(on: boolean): Promise<void>;
  /** Start at login: no argument reads, a boolean sets; resolves to what the OS has now. */
  autostart?(on?: boolean): Promise<boolean>;
}

export const desktopSecure = (): DesktopSecure | undefined =>
  (window as unknown as { sanduqDesktop?: { secure?: DesktopSecure } }).sanduqDesktop?.secure;

/** True inside the Electron shell (preload exposes `sanduqDesktop`): the native menu, not the page header, carries settings and theme. */
export const isDesktopShell = (): boolean => (window as unknown as { sanduqDesktop?: unknown }).sanduqDesktop !== undefined;

/** process.platform of the Electron shell ('win32', 'darwin', 'linux'); '' in a browser. */
export const desktopPlatform = (): string => (window as unknown as { sanduqDesktop?: { platform?: string } }).sanduqDesktop?.platform ?? '';

/** Site-icon loader of the Electron shell (ADR 0010); undefined in a browser, which only shows the saved icons. */
export const desktopSiteIcon = (): IconLoader | undefined =>
  (window as unknown as { sanduqDesktop?: { siteIcon?: IconLoader } }).sanduqDesktop?.siteIcon;

/** «⌘F» on Apple platforms, «Ctrl F» elsewhere (the artboard is drawn for macOS). */
export const findKeyHint = (): string => (/^(darwin|mac)/i.test(desktopPlatform() || navigator.platform) ? '⌘F' : 'Ctrl F');

export const isDesktopLockReason = (r: string): r is DesktopLockReason =>
  r === 'screen' || r === 'sleep' || r === 'minimize' || r === 'close';
