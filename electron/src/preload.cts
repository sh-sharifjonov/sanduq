import { contextBridge, ipcRenderer } from 'electron';

// Narrow surface: values and named functions on fixed channels only, never ipcRenderer itself.
// Channel names are duplicated from loopback.ts / appMenu.ts / secureShell.ts on purpose (this sandboxed preload must not pull in node modules).
const auth = Object.freeze({
  signIn: (): Promise<{ persistent: boolean }> => ipcRenderer.invoke('sanduq:auth:sign-in'),
  // `stale`: the token that just got a 401, so main renews instead of returning its cached copy.
  getAccessToken: (stale?: string): Promise<string> => ipcRenderer.invoke('sanduq:auth:token', stale),
  signOut: (): Promise<void> => ipcRenderer.invoke('sanduq:auth:sign-out'),
});
// Native menu (UI.md 5.12): the page sends the tree/flags, receives clicked command ids.
const menu = Object.freeze({
  setState: (state: unknown): void => ipcRenderer.send('sanduq:menu:state', state),
  onCommand: (cb: (id: string) => void): (() => void) => {
    const h = (_e: unknown, id: unknown): void => { if (typeof id === 'string') cb(id); };
    ipcRenderer.on('sanduq:menu:command', h);
    return () => { ipcRenderer.removeListener('sanduq:menu:command', h); };
  },
});
// Clipboard with Windows history markers and lock events (UI.md 5.12).
const secure = Object.freeze({
  copy: (text: string, kind: string, clearSec?: number): Promise<void> => ipcRenderer.invoke('sanduq:copy', text, kind, clearSec),
  clear: (): Promise<void> => ipcRenderer.invoke('sanduq:clear'),
  quit: (): Promise<void> => ipcRenderer.invoke('sanduq:quit'),
  closePending: (): Promise<void> => ipcRenderer.invoke('sanduq:close-pending'),
  closeCancel: (): Promise<void> => ipcRenderer.invoke('sanduq:close-cancel'),
  edit: (cmd: string): Promise<void> => ipcRenderer.invoke('sanduq:edit', cmd),
  setCloseToTray: (on: boolean): Promise<void> => ipcRenderer.invoke('sanduq:close-to-tray', on),
  autostart: (on?: boolean): Promise<boolean> => ipcRenderer.invoke('sanduq:autostart', on),
  onLock(cb: (reason: string) => void): () => void {
    const h = (_e: unknown, reason: unknown) => { if (typeof reason === 'string') cb(reason); };
    ipcRenderer.on('sanduq:lock', h);
    return () => { ipcRenderer.removeListener('sanduq:lock', h); };
  },
});
// Local vault copy = a `.sanduq` file chosen and owned by main; no path ever comes from the page.
const call = <T,>(name: string, arg?: unknown): Promise<T> => ipcRenderer.invoke(`sanduq:vault:${name}`, arg);
const vaultFile = Object.freeze({
  read: (): Promise<string | null> => call('read'),
  write: (json: string): Promise<void> => call('write', json),
  readState: (): Promise<string | null> => call('read-state'),
  writeState: (json: string): Promise<void> => call('write-state', json),
  open: (): Promise<boolean> => call('open'),
  saveAs: (): Promise<boolean> => call('save-as'),
  chooseNew: (): Promise<boolean | 'exists'> => call('choose-new'),
  reveal: (): Promise<void> => call('reveal'),
  path: (): Promise<string | null> => call('path'),
});
// Title-bar overlay colours (hidden title bar): main validates and applies them.
const chrome = Object.freeze({
  setOverlay: (o: { color: string; symbolColor: string; height: number }): void => ipcRenderer.send('sanduq:chrome:overlay', o),
});
// Site icons (ADR 0010): main sends the site name to Google and returns the PNG; null: the site has none. The page itself cannot (CSP, CORS).
const siteIcon = (host: string): Promise<Uint8Array | null> => ipcRenderer.invoke('sanduq:site-icon', host);
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({ platform: process.platform, version, auth, menu, secure, vaultFile, chrome, siteIcon }));
