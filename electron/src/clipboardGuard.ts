import { createHash } from 'node:crypto';

export const CLEAR_MS = 30_000;
export const MIN_CLEAR_S = 10;
export const MAX_CLEAR_S = 300;
export const MAX_LEN = 100_000;
export type CopyKind = 'password' | 'login' | 'url';
const KINDS: readonly string[] = ['password', 'login', 'url'];

/** The delay comes from a renderer: anything but a finite number falls back to the default, the rest is clamped to 10–300 s. */
export const clearDelayMs = (sec: unknown): number =>
  typeof sec === 'number' && Number.isFinite(sec) ? Math.min(MAX_CLEAR_S, Math.max(MIN_CLEAR_S, Math.round(sec))) * 1000 : CLEAR_MS;

export const fingerprint = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** Clear only if the clipboard still holds exactly what we wrote (the user may have copied something else since). */
export const shouldClear = (armed: string | null, current: string): boolean => armed !== null && fingerprint(current) === armed;

// Same formats and values as SecretClipboardFormats.For(Windows) in desktop/src/Sanduq.Platform (DWORD 0 each).
export const WINDOWS_MARKERS = ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'] as const;

/** One ClipboardItem payload: text plus, on Windows, the history/cloud markers (raw formats via Electron's osclipboard type). */
export function clipboardEntries(platform: string, text: string): Record<string, string | Blob> {
  const entries: Record<string, string | Blob> = { 'text/plain': text };
  if (platform === 'win32') {
    for (const name of WINDOWS_MARKERS) entries[`electron application/osclipboard;format="${name}"`] = new Blob([new Uint8Array(4)]);
  }
  return entries;
}

/** IPC arguments come from a renderer: validate before touching the clipboard. */
export function parseCopy(text: unknown, kind: unknown): { text: string; kind: CopyKind } | null {
  if (typeof text !== 'string' || text.length > MAX_LEN || typeof kind !== 'string' || !KINDS.includes(kind)) return null;
  return { text, kind: kind as CopyKind };
}
