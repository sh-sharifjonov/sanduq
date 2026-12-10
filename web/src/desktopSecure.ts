// Electron shell API (electron/src/preload.cts). Absent in a browser. Read at call time, never cached.
export type DesktopLockReason = 'screen' | 'sleep' | 'minimize' | 'close';

export interface DesktopSecure {
  copy(text: string, kind: 'password' | 'login' | 'url'): Promise<void>;
  clear(): Promise<void>;
  quit(): Promise<void>;
  onLock(cb: (reason: string) => void): () => void;
}

export const desktopSecure = (): DesktopSecure | undefined =>
  (window as unknown as { sanduqDesktop?: { secure?: DesktopSecure } }).sanduqDesktop?.secure;

export const isDesktopLockReason = (r: string): r is DesktopLockReason =>
  r === 'screen' || r === 'sleep' || r === 'minimize' || r === 'close';
