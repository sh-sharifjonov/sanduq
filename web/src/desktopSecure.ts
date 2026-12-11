// Electron shell API (electron/src/preload.cts). Absent in a browser. Read at call time, never cached.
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
}

export const desktopSecure = (): DesktopSecure | undefined =>
  (window as unknown as { sanduqDesktop?: { secure?: DesktopSecure } }).sanduqDesktop?.secure;

export const isDesktopLockReason = (r: string): r is DesktopLockReason =>
  r === 'screen' || r === 'sleep' || r === 'minimize' || r === 'close';
