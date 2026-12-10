import { useCallback, useEffect, useRef, useState } from 'react';
import { strings } from '../strings';

export const CLIPBOARD_CLEAR_S = 30;

export interface Toast {
  text: string;
  /** Seconds until the clipboard is cleared (password only). */
  left?: number;
}

/**
 * Copy with auto-clear. The password is wiped from the clipboard after 30 s while the tab lives, and on
 * unmount (lock) / pagehide (SECURITY.md §4.2). Closing the tab cannot be guaranteed (UI.md §5.9).
 */
export function useClipboard() {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const cancel = () => {
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
  };
  const wipe = useCallback(() => {
    if (timer.current === null) return;
    clearInterval(timer.current);
    timer.current = null;
    navigator.clipboard?.writeText('').catch(() => undefined);
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', wipe);
    return () => {
      window.removeEventListener('pagehide', wipe);
      wipe();
    };
  }, [wipe]);

  async function write(value: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      setToast({ text: strings.copyFailed });
      return false;
    }
  }

  async function copyLogin(login: string) {
    if (!(await write(login))) return;
    cancel(); // the clipboard now holds the login; a pending wipe would only destroy it
    setToast({ text: strings.loginCopied });
  }

  async function copyPassword(password: string) {
    if (!(await write(password))) return;
    cancel();
    let left = CLIPBOARD_CLEAR_S;
    setToast({ text: strings.passwordCopied, left });
    timer.current = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        wipe();
        setToast(null);
      } else setToast({ text: strings.passwordCopied, left });
    }, 1000);
  }

  return { toast, copyLogin, copyPassword, wipe };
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
