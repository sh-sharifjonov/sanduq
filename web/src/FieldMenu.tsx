// Own context menu instead of the browser's: text fields get Cut / Copy / Paste / Select all, the rest of the page gets none
// (rows and groups have their own menus). Electron: main performs the edit on the focused field (webContents.cut/copy/paste),
// the page never reads the clipboard; browser: the async Clipboard API on the click.
// A revealed secret (shown password, TOTP key, recovery code) is copied like «Копировать пароль»: marked and auto-cleared —
// from the menu and from Ctrl+C / Ctrl+X alike.
import { useEffect, useRef, useState } from 'react';
import { PopupMenu } from './main/KpParts';
import type { MenuItem } from './main/MenuBar';
import { useClipboard } from './main/useClipboard';
import { strings } from './strings';

export type EditCommand = 'cut' | 'copy' | 'paste' | 'selectAll';
type Field = HTMLInputElement | HTMLTextAreaElement;
const TEXT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number', '']);

const nativeEdit = (): ((cmd: EditCommand) => Promise<void>) | undefined =>
  (window as unknown as { sanduqDesktop?: { secure?: { edit?: (cmd: EditCommand) => Promise<void> } } }).sanduqDesktop?.secure?.edit;

function fieldOf(target: EventTarget | null): Field | null {
  const el = target instanceof Element ? target.closest('input, textarea') : null;
  if (el instanceof HTMLTextAreaElement) return el;
  return el instanceof HTMLInputElement && TEXT_TYPES.has(el.type) ? el : null;
}

/** Fields closed to password managers are exactly the secret ones; `.secret` marks secrets shown as plain text. */
const isSecretField = (f: Field) => f.matches('[data-1p-ignore]');
const secretTextSelected = (sel: Selection) => [...document.querySelectorAll('.secret')].some((n) => sel.getRangeAt(0).intersectsNode(n));

/** Puts text into the field as typing would: React sees an input event, maxLength and single-line rules hold. */
function insert(f: Field, text: string, start: number, end: number) {
  let t = f instanceof HTMLInputElement ? text.replace(/[\r\n]+/g, '') : text;
  if (f.maxLength >= 0) t = t.slice(0, Math.max(0, f.maxLength - (f.value.length - (end - start))));
  f.setRangeText(t, start, end, 'end');
  f.dispatchEvent(new Event('input', { bubbles: true }));
}

type CopySecret = (text: string) => Promise<boolean>;

async function takeSecret(cmd: 'cut' | 'copy', f: Field, start: number, end: number, copySecret: CopySecret) {
  if ((await copySecret(f.value.slice(start, end))) && cmd === 'cut') insert(f, '', start, end);
}

async function run(cmd: EditCommand, f: Field, start: number, end: number, copySecret: CopySecret) {
  f.focus();
  f.setSelectionRange(start, end);
  if ((cmd === 'cut' || cmd === 'copy') && isSecretField(f)) return takeSecret(cmd, f, start, end, copySecret);
  const native = nativeEdit();
  if (native) return native(cmd);
  if (cmd === 'selectAll') return f.select();
  if (cmd === 'paste') return insert(f, await navigator.clipboard.readText(), start, end);
  await navigator.clipboard.writeText(f.value.slice(start, end));
  if (cmd === 'cut') insert(f, '', start, end);
}

/** `clearSec` — seconds until a copied secret is wiped (Settings). Remounting (lock, unlock) wipes it at once. */
export function FieldMenu({ clearSec }: { clearSec?: number }) {
  const { copyPassword } = useClipboard(clearSec);
  const copySecret = useRef<CopySecret>(copyPassword);
  copySecret.current = copyPassword;
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  useEffect(() => {
    const on = (e: MouseEvent) => {
      e.preventDefault();
      const f = fieldOf(e.target);
      if (!f) return;
      const start = f.selectionStart ?? 0;
      const end = f.selectionEnd ?? start;
      const editable = !f.readOnly && !f.disabled;
      // A hidden password is never copied from here: the app's own «Копировать пароль» marks and clears the clipboard.
      const secret = f instanceof HTMLInputElement && f.type === 'password';
      const act = (cmd: EditCommand) => () => void run(cmd, f, start, end, copySecret.current).catch(() => undefined); // refused clipboard: nothing happens
      setMenu({ x: e.clientX, y: e.clientY, items: [
        ...(secret ? [] : [
          { label: strings.editCut, keys: 'Ctrl+X', disabled: !editable || start === end, onSelect: act('cut') },
          { label: strings.editCopy, keys: 'Ctrl+C', disabled: start === end, onSelect: act('copy') },
        ]),
        { label: strings.editPaste, keys: 'Ctrl+V', disabled: !editable, onSelect: act('paste') },
        { label: strings.editSelectAll, keys: 'Ctrl+A', disabled: f.value === '', onSelect: act('selectAll') },
      ] });
    };
    // Ctrl+C / Ctrl+X and the macOS Edit menu.
    const onCopy = (e: ClipboardEvent) => {
      const cmd = e.type as 'cut' | 'copy';
      const f = fieldOf(e.target);
      if (f) {
        const start = f.selectionStart ?? 0;
        const end = f.selectionEnd ?? start;
        if (!isSecretField(f) || start === end || (cmd === 'cut' && (f.readOnly || f.disabled))) return;
        e.preventDefault();
        void takeSecret(cmd, f, start, end, copySecret.current);
        return;
      }
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !secretTextSelected(sel)) return;
      e.preventDefault();
      void copySecret.current(sel.toString());
    };
    document.addEventListener('contextmenu', on);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    return () => {
      document.removeEventListener('contextmenu', on);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
    };
  }, []);
  return menu && <PopupMenu x={menu.x} y={menu.y} label={strings.editMenu} items={menu.items} onClose={() => setMenu(null)} />;
}
