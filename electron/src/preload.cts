import { contextBridge, ipcRenderer } from 'electron';

// Narrow surface: ipcRenderer itself is never exposed, only these named channels.
const secure = Object.freeze({
  copy: (text: string, kind: string): Promise<void> => ipcRenderer.invoke('sanduq:copy', text, kind),
  clear: (): Promise<void> => ipcRenderer.invoke('sanduq:clear'),
  quit: (): Promise<void> => ipcRenderer.invoke('sanduq:quit'),
  onLock(cb: (reason: string) => void): () => void {
    const h = (_e: unknown, reason: unknown) => { if (typeof reason === 'string') cb(reason); };
    ipcRenderer.on('sanduq:lock', h);
    return () => { ipcRenderer.removeListener('sanduq:lock', h); };
  },
});
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({ platform: process.platform, version, secure }));
