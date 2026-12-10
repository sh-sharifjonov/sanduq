import { contextBridge } from 'electron';

// Narrow, read-only surface. No ipcRenderer and no IPC channels yet.
const prefix = '--sanduq-version=';
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
contextBridge.exposeInMainWorld('sanduqDesktop', Object.freeze({ platform: process.platform, version }));
