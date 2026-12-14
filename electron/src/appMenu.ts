import { ipcMain, Menu, type MenuItemConstructorOptions } from 'electron';
import { isAppUrl } from './policy.js';

// Only ids, labels and booleans cross IPC (UI.md 5.12): never entry data. The web page owns the tree (one source with the page MenuBar).
export const MENU_STATE_CHANNEL = 'sanduq:menu:state';
export const MENU_COMMAND_CHANNEL = 'sanduq:menu:command';

export interface NativeItem {
  id: string;
  label: string;
  enabled: boolean;
  checked?: boolean;
  /** Registered accelerator (Electron syntax). */
  accel?: string;
  /** Shown in the label only; the page itself handles the key (UI.md 5.12: Ctrl+C, Del, Ctrl+E, F2, Ctrl+F). */
  accelLabel?: string;
  /** Separator before this item. */
  sep?: boolean;
}
export interface NativeMenu { label: string; items: NativeItem[] }

const ACCEL = /^[A-Za-z0-9+]{1,30}$/;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const accelOf = (v: unknown): string | undefined => (typeof v === 'string' && ACCEL.test(v) ? v : undefined);

/** Validates untrusted renderer input; null if malformed. */
export function parseMenuState(raw: unknown): NativeMenu[] | null {
  if (!Array.isArray(raw) || raw.length > 20) return null;
  const out: NativeMenu[] = [];
  for (const m of raw) {
    if (!isRec(m) || typeof m.label !== 'string' || !Array.isArray(m.items) || m.items.length > 40) return null;
    const items: NativeItem[] = [];
    for (const i of m.items) {
      if (!isRec(i) || typeof i.id !== 'string' || typeof i.label !== 'string' || typeof i.enabled !== 'boolean') return null;
      const accel = accelOf(i.accel);
      const accelLabel = accelOf(i.accelLabel);
      items.push({
        id: i.id.slice(0, 40), label: i.label.slice(0, 80), enabled: i.enabled,
        ...(typeof i.checked === 'boolean' && { checked: i.checked }),
        ...(accel && { accel }),
        ...(accelLabel && { accelLabel }),
        ...(i.sep === true && { sep: true }),
      });
    }
    out.push({ label: m.label.slice(0, 40), items });
  }
  return out;
}

/**
 * macOS: the app menu (About, Hide, Quit ⌘Q) and Edit — text fields get ⌘C/⌘V/⌘A only through Edit roles, also on
 * the unlock screen before the page sends its menu. Chromium gives web content the key first, so the page's own ⌘C
 * (copy password in the list) still wins there.
 */
export const MAC_BASE_MENU: MenuItemConstructorOptions[] = [
  { role: 'appMenu' },
  {
    label: 'Правка',
    submenu: [
      { role: 'undo', label: 'Отменить' }, { role: 'redo', label: 'Повторить' }, { type: 'separator' },
      { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' }, { role: 'paste', label: 'Вставить' },
      { role: 'selectAll', label: 'Выбрать всё' },
    ],
  },
];

/** Pure: state -> Electron menu template. `run` receives the id of a clicked command. */
export function buildTemplate(state: NativeMenu[], run: (id: string) => void, platform: string = process.platform): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin';
  const menus = state.map((m) => ({
    label: m.label,
    submenu: m.items.filter((i) => !(mac && i.id === 'exit')).flatMap((i): MenuItemConstructorOptions[] => {
      const item: MenuItemConstructorOptions = i.id === 'exit'
        ? { label: i.label, role: 'quit', enabled: i.enabled, accelerator: 'Alt+F4', registerAccelerator: false }
        : {
          label: i.label, enabled: i.enabled, click: () => run(i.id),
          ...(i.checked !== undefined && { type: 'checkbox' as const, checked: i.checked }),
          ...(i.accel && { accelerator: i.accel }),
          ...(!i.accel && i.accelLabel && { accelerator: i.accelLabel, registerAccelerator: false }),
        };
      return i.sep ? [{ type: 'separator' }, item] : [item];
    }),
  }));
  return mac ? [...MAC_BASE_MENU, ...menus] : menus; // on macOS Quit lives in the app menu, not in File
}

export function installAppMenu(): void {
  // Until the vault screen sends its state: no default Electron menu (macOS: app menu + Edit only).
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate(MAC_BASE_MENU) : null);
  ipcMain.on(MENU_STATE_CHANNEL, (event, raw: unknown) => {
    if (!event.senderFrame || !isAppUrl(event.senderFrame.url)) return;
    const state = parseMenuState(raw);
    if (!state) return;
    const sender = event.sender;
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildTemplate(state, (id) => {
      if (!sender.isDestroyed()) sender.send(MENU_COMMAND_CHANNEL, id);
    })));
  });
}
