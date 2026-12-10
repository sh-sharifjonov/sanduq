import { contextBridge, ipcRenderer } from 'electron';

// Narrow surface: ipcRenderer itself is never exposed.
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({
  platform: process.platform,
  version,
  // Native menu (UI.md 5.12): the page sends the tree/flags, receives clicked command ids. Fixed channels only.
  menu: Object.freeze({
    setState: (state: unknown): void => ipcRenderer.send('sanduq:menu:state', state),
    onCommand: (cb: (id: string) => void): (() => void) => {
      const h = (_e: unknown, id: unknown): void => { if (typeof id === 'string') cb(id); };
      ipcRenderer.on('sanduq:menu:command', h);
      return () => { ipcRenderer.removeListener('sanduq:menu:command', h); };
    },
  }),
}));
