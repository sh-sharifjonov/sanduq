import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: {}, ipcMain: { on: () => {} }, nativeTheme: { shouldUseDarkColors: false } }));
const { WINDOW_MIN, initialOverlay, parseOverlay, titleBarOptions } = await import('../src/titleBar.js');

describe('title bar overlay', () => {
  const ok = { color: '#2a2a2d', symbolColor: '#F5F5F7', height: 52 };
  it('accepts two hex colours and a sane height', () => expect(parseOverlay(ok)).toEqual(ok));
  it.each([
    null, 'x', { ...ok, color: 'red' }, { ...ok, color: '#fff' }, { ...ok, symbolColor: 'url(x)' },
    { ...ok, height: 10 }, { ...ok, height: 500 }, { ...ok, height: 40.5 }, { ...ok, height: '52' }, { color: '#000000' },
  ])('rejects %j', (raw) => expect(parseOverlay(raw)).toBeNull());

  it('Windows/Linux: hidden title bar with the native controls overlay (right side); macOS: inset traffic lights', () => {
    expect(titleBarOptions('win32', false)).toMatchObject({ titleBarStyle: 'hidden', titleBarOverlay: initialOverlay(false) });
    expect(titleBarOptions('linux', true)).toMatchObject({ titleBarStyle: 'hidden', titleBarOverlay: { color: '#2a2a2d' } });
    expect(titleBarOptions('darwin', false)).toMatchObject({ titleBarStyle: 'hiddenInset' });
    expect(titleBarOptions('darwin', false)).not.toHaveProperty('titleBarOverlay');
  });

  it('the window cannot be narrower than the web layout breakpoint (960 px)', () => {
    expect(WINDOW_MIN).toEqual({ minWidth: 960, minHeight: 640 });
  });
});
