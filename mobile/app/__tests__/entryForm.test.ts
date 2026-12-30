import { canSave, emptyForm, formFromEntry, isDirty, toDraft, totpError } from '../src/services/entryForm';
import type { VaultEntry } from '../../../packages/core/src/sanduq';

const entry: VaultEntry = {
  id: 'id', title: 'GH', username: 'u', password: 'p', url: 'https://github.com', folderId: 'f', notes: 'n',
  totp: 'otpauth://totp/GH?secret=JBSWY3DPEHPK3PXP', backupCodes: [], icon: '', iconFetchedAt: 0, createdAt: 1, updatedAt: 1, deleted: false,
};

test('пустая форма не сохраняется без названия', () => {
  expect(canSave(emptyForm())).toBe(false);
  expect(canSave({ ...emptyForm(), title: '   ' })).toBe(false);
  expect(canSave({ ...emptyForm(), title: 'A' })).toBe(true);
});

test('папка по умолчанию — текущая', () => expect(emptyForm('abc').folderId).toBe('abc'));

test('isDirty замечает любое изменение', () => {
  const a = formFromEntry(entry);
  expect(isDirty(a, formFromEntry(entry))).toBe(false);
  expect(isDirty(a, { ...a, notes: 'x' })).toBe(true);
  expect(isDirty(a, { ...a, folderId: '' })).toBe(true);
});

describe('TOTP в форме', () => {
  const base = { ...emptyForm(), title: 'A' };
  const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  test('голый секрет нормализуется в otpauth-URI', () => {
    const ok = { ...base, totp: SECRET.toLowerCase().replace(/(.{4})/g, '$1 ') };   // как показывают сервисы: группами
    expect(totpError(ok)).toBeNull();
    expect(toDraft(ok).totp).toBe(`otpauth://totp/Sanduq?secret=${SECRET}`);
  });

  test('otpauth-URI принимается и каноничен; пусто = нет TOTP', () => {
    const f = { ...base, totp: 'otpauth://totp/GH:me?secret=jbswy3dpehpk3pxp&issuer=GH' };
    expect(canSave(f)).toBe(true);
    expect(toDraft(f).totp).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(toDraft({ ...base, totp: '  ' }).totp).toBe('');
  });

  test('мусор — понятная ошибка, сохранить нельзя, секрет в тексте не повторяется', () => {
    const f = { ...base, totp: 'not*base32!' };
    expect(totpError(f)).toMatch(/TOTP/);
    expect(totpError(f)).not.toContain('not*base32');
    expect(canSave(f)).toBe(false);
  });

  test('нетронутое нераспознанное значение сохраняется как есть и не мешает правке остального', () => {
    const e = { ...entry, totp: 'otpauth://hotp/x?secret=ABC' };
    const f = formFromEntry(e);
    expect(totpError(f)).toBeNull();
    expect(canSave(f)).toBe(true);
    expect(toDraft(f).totp).toBe(e.totp);
    expect(isDirty(f, { ...f, totp: 'x' })).toBe(true);
  });

  test('форма запоминает исходное значение', () => {
    expect(formFromEntry(entry)).toMatchObject({ totp: entry.totp, totpOrig: entry.totp });
    expect(emptyForm()).toMatchObject({ totp: '', totpOrig: '' });
  });
});

test('черновик обрезает название и URL', () => {
  expect(toDraft({ ...emptyForm(), title: ' A ', url: ' https://x ' })).toMatchObject({ title: 'A', url: 'https://x' });
});
