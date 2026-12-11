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
  onLock(cb: (reason: string) => void): () => void {
    const h = (_e: unknown, reason: unknown) => { if (typeof reason === 'string') cb(reason); };
    ipcRenderer.on('sanduq:lock', h);
    return () => { ipcRenderer.removeListener('sanduq:lock', h); };
  },
});
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({ platform: process.platform, version, auth, menu, secure }));
