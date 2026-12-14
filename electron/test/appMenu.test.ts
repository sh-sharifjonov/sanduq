import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { on: vi.fn() }, Menu: { setApplicationMenu: vi.fn(), buildFromTemplate: vi.fn() } }));
const { buildTemplate, parseMenuState } = await import('../src/appMenu.js');

const state = [
  { label: 'Файл', items: [
    { id: 'lock', label: 'Заблокировать', enabled: true, accel: 'Ctrl+L' },
    { id: 'exit', label: 'Выход', enabled: true, sep: true },
  ] },
  { label: 'Запись', items: [
    { id: 'copyPassword', label: 'Копировать пароль', enabled: false, accelLabel: 'Ctrl+C' },
    { id: 'viewDetails', label: 'Панель', enabled: true, checked: true },
  ] },
];

describe('buildTemplate', () => {
  it('maps items, separators, accelerators and flags', () => {
    const run = vi.fn();
    const t = buildTemplate(state, run, 'win32');
    expect(t.map((m) => m.label)).toEqual(['Файл', 'Запись']);
    const file = t[0]!.submenu as Electron.MenuItemConstructorOptions[];
    expect(file[0]).toMatchObject({ label: 'Заблокировать', accelerator: 'Ctrl+L', enabled: true });
    expect(file[0]!.registerAccelerator).toBeUndefined();
    expect(file[1]).toEqual({ type: 'separator' });
    expect(file[2]).toMatchObject({ role: 'quit' });
    (file[0]!.click as () => void)();
    expect(run).toHaveBeenCalledWith('lock');
    const entry = t[1]!.submenu as Electron.MenuItemConstructorOptions[];
    expect(entry[0]).toMatchObject({ enabled: false, accelerator: 'Ctrl+C', registerAccelerator: false });
    expect(entry[1]).toMatchObject({ type: 'checkbox', checked: true });
  });

  it('macOS: app menu and Edit (⌘C/⌘V in text fields) come first; File has no Exit (Quit is in the app menu)', () => {
    const t = buildTemplate(state, vi.fn(), 'darwin');
    expect(t[0]).toEqual({ role: 'appMenu' });
    expect((t[1]!.submenu as Electron.MenuItemConstructorOptions[]).map((i) => i.role).filter(Boolean))
      .toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']);
    expect(t.slice(2).map((m) => m.label)).toEqual(['Файл', 'Запись']);
    const file = t[2]!.submenu as Electron.MenuItemConstructorOptions[];
    expect(file.some((i) => i.role === 'quit')).toBe(false);
  });
});

describe('parseMenuState', () => {
  it('accepts a valid state and drops bad accelerators', () => {
    expect(parseMenuState(state)).toHaveLength(2);
    const bad = [{ label: 'x', items: [{ id: 'a', label: 'a', enabled: true, accel: 'Ctrl+<script>' }] }];
    expect(parseMenuState(bad)![0]!.items[0]!.accel).toBeUndefined();
  });
  it.each([null, 'x', [{ label: 1, items: [] }], [{ label: 'x', items: [{ id: 'a', label: 'a' }] }], [{ label: 'x', items: 5 }]])('rejects %j', (v) => {
    expect(parseMenuState(v)).toBeNull();
  });
});

describe('KeePass tail commands (duplicate, move, search by tag, recent)', () => {
  const items = [
    { id: 'duplicateEntry', label: 'Дублировать запись', enabled: true, accel: 'Ctrl+K' },
    { id: 'moveEntry', label: 'Переместить в…', enabled: true },
    { id: 'byTag', label: 'По тегу…', enabled: true },
    { id: 'recent', label: 'Недавно изменённые', enabled: true },
  ];
  it('survives validation in order and builds with accelerators and click ids', () => {
    const parsed = parseMenuState([{ label: 'Запись', items }])!;
    expect(parsed[0]!.items.map((i) => i.id)).toEqual(items.map((i) => i.id));
    const run = vi.fn();
    const sub = buildTemplate(parsed, run, 'win32')[0]!.submenu as Electron.MenuItemConstructorOptions[];
    expect(sub[0]).toMatchObject({ accelerator: 'Ctrl+K' });
    (sub[1]!.click as () => void)();
    expect(run).toHaveBeenCalledWith('moveEntry');
  });
});
