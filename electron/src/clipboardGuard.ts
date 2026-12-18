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

// Win+V history / cloud clipboard opt-out (DWORD 0 each), as the removed C# Sanduq.Platform did.
export const WINDOWS_MARKERS = ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'] as const;

// macOS: only the type matters (nspasteboard.org); Linux: KDE Klipper and compatible managers skip "secret".
export const MAC_MARKER = 'org.nspasteboard.ConcealedType';
export const KDE_MARKER = 'x-kde-passwordManagerHint';

const raw = (name: string) => `electron application/osclipboard;format="${name}"`;

/** One ClipboardItem payload: text plus the platform's "secret" markers (raw formats via Electron's osclipboard type). */
export function clipboardEntries(platform: string, text: string): Record<string, string | Blob> {
  const entries: Record<string, string | Blob> = { 'text/plain': text };
  if (platform === 'win32') for (const name of WINDOWS_MARKERS) entries[raw(name)] = new Blob([new Uint8Array(4)]);
  if (platform === 'darwin') entries[raw(MAC_MARKER)] = new Blob(['1']);
  if (platform === 'linux') entries[raw(KDE_MARKER)] = new Blob(['secret']);
  return entries;
}

/**
 * Linux has no 'lock-screen' event in Electron; Chromium reports 'locked' from the session's ScreenSaver D-Bus service
 * (GNOME, KDE, XFCE…). Returns a poll step that fires once per lock, not on every tick while locked.
 */
export function lockEdge(isLocked: () => boolean, onLock: () => void): () => void {
  let was = false;
  return () => {
    const now = isLocked();
    if (now && !was) onLock();
    was = now;
  };
}

/** IPC arguments come from a renderer: validate before touching the clipboard. */
export function parseCopy(text: unknown, kind: unknown): { text: string; kind: CopyKind } | null {
  if (typeof text !== 'string' || text.length > MAX_LEN || typeof kind !== 'string' || !KINDS.includes(kind)) return null;
  return { text, kind: kind as CopyKind };
}

/** Field context menu commands main may run on the focused field of the window (webContents.cut/copy/paste/selectAll). */
const EDIT_COMMANDS = ['cut', 'copy', 'paste', 'selectAll'] as const;
export type EditCommand = (typeof EDIT_COMMANDS)[number];
export const parseEdit = (cmd: unknown): EditCommand | null =>
  typeof cmd === 'string' && (EDIT_COMMANDS as readonly string[]).includes(cmd) ? (cmd as EditCommand) : null;
