import { describe, expect, it } from 'vitest';
import { clearDelayMs, clipboardEntries, fingerprint, KDE_MARKER, lockEdge, MAC_MARKER, MAX_LEN, parseCopy, shouldClear, WINDOWS_MARKERS, parseEdit } from '../src/clipboardGuard.js';

describe('clipboardEntries', () => {
  it('Windows: text plus the three markers as DWORD 0', async () => {
    const e = clipboardEntries('win32', 'pw');
    expect(WINDOWS_MARKERS).toEqual(['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']);
    expect(Object.keys(e)).toEqual(['text/plain', ...WINDOWS_MARKERS.map((n) => `electron application/osclipboard;format="${n}"`)]);
    expect(e['text/plain']).toBe('pw');
    for (const v of Object.values(e).slice(1)) {
      expect(new Uint8Array(await (v as Blob).arrayBuffer())).toEqual(new Uint8Array(4));
    }
  });
  it('macOS: ConcealedType; Linux: the KDE password-manager hint = "secret"', async () => {
    const mac = clipboardEntries('darwin', 'pw');
    expect(Object.keys(mac)).toEqual(['text/plain', `electron application/osclipboard;format="${MAC_MARKER}"`]);
    const kde = clipboardEntries('linux', 'pw');
    expect(Object.keys(kde)).toEqual(['text/plain', `electron application/osclipboard;format="${KDE_MARKER}"`]);
    expect(await (Object.values(kde)[1] as Blob).text()).toBe('secret');
    expect(kde['text/plain']).toBe('pw');
  });
  it('other platforms: text only', () => {
    expect(clipboardEntries('freebsd', 'pw')).toEqual({ 'text/plain': 'pw' });
  });
});

describe('lockEdge (Linux screen-lock poll)', () => {
  it('fires once per lock, again only after an unlock', () => {
    const states = [false, true, true, false, true];
    let n = 0;
    let calls = 0;
    const step = lockEdge(() => states[n++]!, () => { calls++; });
    for (let i = 0; i < states.length; i++) step();
    expect(calls).toBe(2);
  });
});

describe('shouldClear', () => {
  it('clears only our own text', () => {
    const armed = fingerprint('s3cret');
    expect(shouldClear(armed, 's3cret')).toBe(true);
    expect(shouldClear(armed, 'something else')).toBe(false);
    expect(shouldClear(armed, '')).toBe(false);
    expect(shouldClear(null, 's3cret')).toBe(false);
  });
});

describe('parseCopy', () => {
  it('accepts known kinds', () => {
    expect(parseCopy('x', 'password')).toEqual({ text: 'x', kind: 'password' });
    expect(parseCopy('', 'url')).toEqual({ text: '', kind: 'url' });
  });
  it('rejects bad input', () => {
    expect(parseCopy(1, 'password')).toBeNull();
    expect(parseCopy('x', 'other')).toBeNull();
    expect(parseCopy('x', undefined)).toBeNull();
    expect(parseCopy('x'.repeat(MAX_LEN + 1), 'login')).toBeNull();
  });
});

describe('clearDelayMs', () => {
  it('clamps to 10-300 s and falls back to 30 s for junk', () => {
    expect(clearDelayMs(45)).toBe(45_000);
    expect(clearDelayMs(1)).toBe(10_000);
    expect(clearDelayMs(99999)).toBe(300_000);
    expect(clearDelayMs(undefined)).toBe(30_000);
    expect(clearDelayMs('5')).toBe(30_000);
    expect(clearDelayMs(NaN)).toBe(30_000);
  });
});

describe('parseEdit', () => {
  it('accepts only the four field-menu commands', () => {
    for (const c of ['cut', 'copy', 'paste', 'selectAll']) expect(parseEdit(c)).toBe(c);
    for (const c of ['undo', 'delete', 'reload', '', 1, null, 'copy ']) expect(parseEdit(c)).toBeNull();
  });
});
