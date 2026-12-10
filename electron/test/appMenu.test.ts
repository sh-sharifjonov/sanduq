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
    const t = buildTemplate(state, run);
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
