import { createAutolock, type AutolockAppState } from '../src/services/autolock';
import { AUTOLOCK_DEFAULT_SECONDS, clampAutolockSeconds, createSettingsStore, parseSettings, SETTINGS_FILE_NAME } from '../src/store/settingsStore';
import type { VaultFs } from '../src/sync/LocalVaultStore';

function setup(timeout = 30, unlocked = true) {
  let listener: (s: string) => void = () => undefined;
  let removed = false;
  const appState: AutolockAppState = {
    addEventListener: (_t, l) => { listener = l; return { remove: () => { removed = true; } }; },
  };
  const env = { t: 1_000_000, timeout, unlocked, locks: 0 };
  const al = createAutolock({
    appState, now: () => env.t, getTimeoutSeconds: () => env.timeout, isUnlocked: () => env.unlocked,
    lock: () => { env.locks++; env.unlocked = false; },
  });
  al.start();
  return { env, al, emit: (s: string) => listener(s), wasRemoved: () => removed };
}

test('короче таймаута — не блокируем, ровно таймаут — блокируем', () => {
  const a = setup(30);
  a.emit('background'); a.env.t += 29_999; a.emit('active');
  expect(a.env.locks).toBe(0);
  a.emit('background'); a.env.t += 30_000; a.emit('active');
  expect(a.env.locks).toBe(1);
});

test('таймаут 0 — блокировка сразу при уходе в фон', () => {
  const a = setup(0);
  a.emit('background');
  expect(a.env.locks).toBe(1);
});

test('inactive не считается фоном, active без фона ничего не делает', () => {
  const a = setup(0);
  a.emit('inactive'); a.emit('active');
  expect(a.env.locks).toBe(0);
});

test('inactive → background: отсчёт от background', () => {
  const a = setup(10);
  a.emit('inactive'); a.env.t += 5_000; a.emit('background'); a.env.t += 9_000; a.emit('active');
  expect(a.env.locks).toBe(0);
});

test('заблокировано — повторно не блокируем', () => {
  const a = setup(0, false);
  a.emit('background'); a.emit('active');
  expect(a.env.locks).toBe(0);
});

test('check: срок вышел — блокируем до события active (окно автозаполнения); не вышел — отсчёт продолжается', () => {
  const a = setup(30);
  a.al.check();
  a.emit('background'); a.env.t += 29_999; a.al.check();
  expect(a.env.locks).toBe(0);
  a.env.t += 1; a.al.check();
  expect(a.env.locks).toBe(1);
  a.emit('active');
  expect(a.env.locks).toBe(1);
});

test('таймаут читается при уходе в фон', () => {
  const a = setup(300);
  a.env.timeout = 5;
  a.emit('background'); a.env.t += 6_000; a.emit('active');
  expect(a.env.locks).toBe(1);
});

test('часы переведены назад — блокируем', () => {
  const a = setup(30);
  a.emit('background'); a.env.t -= 1000; a.emit('active');
  expect(a.env.locks).toBe(1);
});

test('stop снимает подписку', () => {
  const a = setup();
  a.al.stop();
  expect(a.wasRemoved()).toBe(true);
});

function memFs(): VaultFs & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files, documentDirectory: 'mem://',
    async exists(u) { return files.has(u); },
    async read(u) { return files.get(u) ?? ''; },
    async write(u, c) { files.set(u, c); },
    async move() { /* не нужен */ },
    async remove(u) { files.delete(u); },
  };
}

describe('настройка таймаута', () => {
  test('значения вне диапазона и мусор', () => {
    expect(clampAutolockSeconds(-5)).toBe(0);
    expect(clampAutolockSeconds(9999)).toBe(300);
    expect(clampAutolockSeconds(NaN)).toBe(AUTOLOCK_DEFAULT_SECONDS);
    expect(clampAutolockSeconds('10')).toBe(AUTOLOCK_DEFAULT_SECONDS);
    expect(parseSettings('не json').autolockSeconds).toBe(30);
    expect(parseSettings('{"autolockSeconds":60}').autolockSeconds).toBe(60);
  });

  test('сохраняется и читается заново', async () => {
    const fs = memFs();
    const a = createSettingsStore(fs);
    await a.getState().load();
    expect(a.getState().autolockSeconds).toBe(30);
    expect(a.getState().themeMode).toBe('system');
    await a.getState().setAutolockSeconds(0);
    expect(JSON.parse(fs.files.get('mem://' + SETTINGS_FILE_NAME)!)).toEqual({ autolockSeconds: 0, themeMode: 'system', keepLocalCopy: false });
    const b = createSettingsStore(fs);
    await b.getState().load();
    expect(b.getState().autolockSeconds).toBe(0);
    expect(b.getState().themeMode).toBe('system');
  });

  test('тема: светлая/тёмная/системная, мусор — системная', async () => {
    expect(parseSettings('{"themeMode":"dark"}').themeMode).toBe('dark');
    expect(parseSettings('{"themeMode":"purple"}').themeMode).toBe('system');
    expect(parseSettings('{"palette":"aurora"}').palette).toBe('aurora');
    expect(parseSettings('{"palette":"purple"}').palette).toBe('emerald');
    expect(parseSettings('не json').themeMode).toBe('system');
    const fs = memFs();
    const a = createSettingsStore(fs);
    await a.getState().load();
    await a.getState().setThemeMode('dark');
    expect(JSON.parse(fs.files.get('mem://' + SETTINGS_FILE_NAME)!)).toEqual({ autolockSeconds: 30, themeMode: 'dark', keepLocalCopy: false });
    const b = createSettingsStore(fs);
    await b.getState().load();
    expect(b.getState().themeMode).toBe('dark');
    await b.getState().setPalette('aurora');
    const c = createSettingsStore(fs);
    await c.getState().load();
    expect([c.getState().themeMode, c.getState().palette]).toEqual(['dark', 'aurora']);
  });
});
