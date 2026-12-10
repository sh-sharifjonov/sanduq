import { contextBridge, ipcRenderer } from 'electron';

// Narrow surface: values and named functions only, never ipcRenderer itself.
// Channel names are duplicated from loopback.ts on purpose (this sandboxed preload must not pull in node:http).
const auth = Object.freeze({
  signIn: (): Promise<{ persistent: boolean }> => ipcRenderer.invoke('sanduq:auth:sign-in'),
  // `stale`: the token that just got a 401, so main renews instead of returning its cached copy.
  getAccessToken: (stale?: string): Promise<string> => ipcRenderer.invoke('sanduq:auth:token', stale),
  signOut: (): Promise<void> => ipcRenderer.invoke('sanduq:auth:sign-out'),
});
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({ platform: process.platform, version, auth }));
