import { useCallback, useEffect, useRef, useState } from 'react';
import { strings } from '../strings';
import { desktopSecure } from '../desktopSecure';

export const CLIPBOARD_CLEAR_S = 30;

export interface Toast {
  text: string;
  /** Seconds until the clipboard is cleared (password only). */
  left?: number;
}

/** Who wrote last: the open vault and the field menu each have a hook; an older pending wipe must not erase the other's newer copy. */
let lastWriter: object | null = null;

/**
 * Copy with auto-clear. The password is wiped `clearSec` (30 by default) after copying, measured by a deadline (hidden tabs throttle
 * timers), and on unmount (lock) / pagehide (SECURITY.md §4.2). A wipe stays pending until writeText('') succeeds:
 * it rejects while the document is unfocused, so it is retried on every tick, on focus and when the tab is visible
 * again. Closing the tab cannot be guaranteed (UI.md §5.9).
 */
export function useClipboard(clearSec: number = CLIPBOARD_CLEAR_S) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const deadline = useRef(0);
  const pending = useRef(false);
  const label = useRef<string>(strings.passwordCopied);

  const stopTimer = () => {
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
  };
  const cancel = () => {
    pending.current = false;
    stopTimer();
  };
  const wipe = useCallback(() => {
    if (!pending.current) return;
    if (lastWriter !== pending) return cancel();
    Promise.resolve(desktopSecure()?.clear() ?? navigator.clipboard?.writeText('')).then(
      () => {
        pending.current = false;
        stopTimer();
      },
      () => undefined, // stays pending: retried on tick / focus / visibilitychange
    );
  }, []);
  const tick = useCallback(() => {
    if (!pending.current) return;
    if (lastWriter !== pending) {
      setToast(null);
      return cancel();
    }
    const left = Math.ceil((deadline.current - Date.now()) / 1000);
    if (left <= 0) {
      setToast(null);
      wipe();
    } else setToast({ text: label.current, left });
  }, [wipe]);

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible' && pending.current && Date.now() >= deadline.current) {
        setToast(null);
        wipe();
      } else tick();
    };
    window.addEventListener('pagehide', wipe);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('pagehide', wipe);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      wipe();
      stopTimer();
    };
  }, [wipe, tick]);

  async function write(value: string, kind: 'password' | 'login' | 'url'): Promise<boolean> {
    try {
      const secure = desktopSecure(); // Electron: main-process clipboard (the page has no clipboard permission there)
      if (secure) await secure.copy(value, kind, clearSec);
      else await navigator.clipboard.writeText(value);
      lastWriter = pending;
      return true;
    } catch {
      setToast({ text: strings.copyFailed });
      return false;
    }
  }

  async function copyLogin(login: string): Promise<boolean> {
    if (!(await write(login, 'login'))) return false;
    cancel(); // the clipboard now holds the login; a pending wipe would only destroy it
    setToast({ text: strings.loginCopied });
    return true;
  }

  async function copyUrl(url: string): Promise<boolean> {
    if (!(await write(url, 'url'))) return false;
    cancel();
    setToast({ text: strings.urlCopied });
    return true;
  }

  async function copyPassword(password: string, text: string = strings.passwordCopied): Promise<boolean> {
    if (!(await write(password, 'password'))) return false;
    label.current = text;
    stopTimer();
    pending.current = true;
    deadline.current = Date.now() + clearSec * 1000;
    setToast({ text, left: clearSec });
    timer.current = setInterval(tick, 1000);
    return true;
  }

  /** A one-time code is a secret too: same clipboard path and auto-clear as the password. */
  const copyTotp = (code: string) => copyPassword(code, strings.totpCopied);
  const copyBackupCode = (code: string) => copyPassword(code, strings.backupCodeCopied);

  return { toast, copyLogin, copyUrl, copyPassword, copyTotp, copyBackupCode, wipe };
}

/** Only http(s) links may be opened (SECURITY.md §4.2); returns the normalised href or null. */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
