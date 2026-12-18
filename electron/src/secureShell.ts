import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, powerMonitor, type IpcMainInvokeEvent } from 'electron';
import { clearDelayMs, clipboardEntries, fingerprint, lockEdge, parseCopy, parseEdit, shouldClear } from './clipboardGuard.js';
import { isAppUrl } from './policy.js';
import { autostartOn, installTray, setAutostart, showWindow } from './tray.js';

// Lock/clipboard shell (UI.md §5.12). Text and Windows markers go in ONE atomic clipboard.write (writeBuffer would
// start a new write per format and empty the clipboard).
const CLOSE_FALLBACK_MS = 10_000;
const LINUX_LOCK_POLL_MS = 3_000;

let armed: string | null = null; // sha256 of the copied password; never the text itself
let timer: ReturnType<typeof setTimeout> | null = null;
let closing = false;
let done = false;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let closeToTray = false; // the page's setting; the window button then hides instead of quitting
let quitting = false; // an explicit quit (tray, menu, Cmd+Q) never hides

export function trusted(e: IpcMainInvokeEvent): boolean {
  return e.senderFrame != null && e.senderFrame === e.sender.mainFrame && isAppUrl(e.senderFrame.url);
}

function disarm(): void {
  armed = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

async function clearIfOurs(): Promise<void> {
  const mine = armed;
  disarm();
  if (shouldClear(mine, await clipboard.readText())) clipboard.clear();
}

function send(win: BrowserWindow | undefined, reason: string): void {
  if (win && !win.isDestroyed()) win.webContents.send('sanduq:lock', reason);
}

/** Call once at module load of main.ts, before `ready`. */
export function setupSecureShell(trayIcon: string): void {
  if (!app.requestSingleInstanceLock()) {
    app.exit(0);
    return;
  }
  app.on('second-instance', showWindow); // also the way back when the desktop shows no tray

  ipcMain.handle('sanduq:copy', async (e, text: unknown, kind: unknown, clearSec?: unknown) => {
    const arg = trusted(e) ? parseCopy(text, kind) : null;
    if (!arg) throw new Error('copy rejected');
    disarm(); // anything copied later replaces the pending password
    try {
      await clipboard.write([new ClipboardItem(clipboardEntries(process.platform, arg.text))]);
    } catch {
      console.warn('clipboard: markers not accepted, copied as plain text'); // never log the text
      await clipboard.writeText(arg.text);
    }
    if (arg.kind === 'password') {
      armed = fingerprint(arg.text);
      timer = setTimeout(() => void clearIfOurs(), clearDelayMs(clearSec));
    }
  });
  // Field context menu: the edit runs on the sender's focused field; the clipboard text never goes to the page.
  ipcMain.handle('sanduq:edit', (e, cmd: unknown) => {
    const c = trusted(e) ? parseEdit(cmd) : null;
    if (c) e.sender[c]();
  });
  ipcMain.handle('sanduq:clear', async (e) => {
    if (trusted(e)) await clearIfOurs();
  });
  ipcMain.handle('sanduq:quit', async (e) => {
    if (!trusted(e)) return;
    await clearIfOurs();
    done = true;
    app.quit();
  });

  // The page has an unsaved draft and asks the user: stop the forced quit while the dialog is open.
  ipcMain.handle('sanduq:close-pending', (e) => {
    if (!trusted(e)) return;
    if (closeTimer !== null) clearTimeout(closeTimer);
    closeTimer = null;
  });
  ipcMain.handle('sanduq:close-cancel', (e) => {
    if (!trusted(e)) return;
    if (closeTimer !== null) clearTimeout(closeTimer);
    closeTimer = null;
    closing = false;
    quitting = false;
  });
  ipcMain.handle('sanduq:close-to-tray', (e, on: unknown) => {
    if (trusted(e) && typeof on === 'boolean') closeToTray = on;
  });
  // No argument: read; a boolean: set, then read back what the OS has.
  ipcMain.handle('sanduq:autostart', (e, on?: unknown) => {
    if (!trusted(e)) return false;
    if (typeof on === 'boolean') setAutostart(on);
    return autostartOn();
  });

  // Quit paths other than the window button (menu Exit, Cmd+Q) go through the window close handler too.
  app.on('before-quit', (event) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (done || !win) return;
    event.preventDefault();
    quitting = true;
    win.close();
  });

  void app.whenReady().then(() => {
    const first = () => BrowserWindow.getAllWindows()[0];
    installTray(trayIcon, () => send(first(), 'tray'));
    const onScreenLock = () => { void clearIfOurs(); send(first(), 'screen'); };
    if (process.platform === 'linux') {
      setInterval(lockEdge(() => powerMonitor.getSystemIdleState(1) === 'locked', onScreenLock), LINUX_LOCK_POLL_MS).unref();
    } else {
      powerMonitor.on('lock-screen', onScreenLock);
    }
    powerMonitor.on('suspend', () => { void clearIfOurs(); send(first(), 'sleep'); });
    powerMonitor.on('shutdown', () => { void clearIfOurs(); send(first(), 'sleep'); });
  });
}

/** The window button = lock + quit: the page flushes the vault, then calls `quit`; a hung page cannot block exit forever. */
export function attachSecureShell(win: BrowserWindow): void {
  win.on('minimize', () => send(win, 'minimize')); // the page decides (setting "lock on minimize")
  win.on('close', (event) => {
    if (done || win.webContents.isCrashed()) return;
    event.preventDefault();
    if (closeToTray && !quitting) return win.hide(); // the vault stays as the lock settings leave it
    if (closing) return;
    closing = true;
    send(win, 'close');
    closeTimer = setTimeout(() => { void clearIfOurs().finally(() => { done = true; app.quit(); }); }, CLOSE_FALLBACK_MS);
    closeTimer.unref();
  });
}
