// iOS / тесты: выбор папки недоступен (на iOS файл виден в «Файлы» через Documents — app.json).
import type { FolderFs } from './vaultLocation';

const no = () => Promise.reject(new Error('folder picker unsupported'));
export const expoFolderFs: FolderFs = { available: false, pick: () => Promise.resolve(null), list: no, create: no, read: no, write: no, remove: no };
