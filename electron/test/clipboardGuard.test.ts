import { describe, expect, it } from 'vitest';
import { clipboardEntries, fingerprint, MAX_LEN, parseCopy, shouldClear, WINDOWS_MARKERS } from '../src/clipboardGuard.js';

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
  it('other platforms: text only', () => {
    expect(clipboardEntries('linux', 'pw')).toEqual({ 'text/plain': 'pw' });
    expect(clipboardEntries('darwin', 'pw')).toEqual({ 'text/plain': 'pw' });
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
