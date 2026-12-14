import { canSave, emptyForm, formFromEntry, isDirty, toDraft } from '../src/services/entryForm';
import type { VaultEntry } from '../../../packages/core/src/sanduq';

const entry: VaultEntry = {
  id: 'id', title: 'GH', username: 'u', password: 'p', url: 'https://github.com', folderId: 'f', notes: 'n',
  totp: 'otpauth://totp/GH?secret=JBSWY3DPEHPK3PXP', createdAt: 1, updatedAt: 1, deleted: false,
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

test('totp в форме пока нет: черновик не трогает totp записи', () => {
  const draft = toDraft(formFromEntry(entry));
  expect('totp' in draft).toBe(false);
  expect({ ...entry, ...draft }.totp).toBe(entry.totp);
});

test('черновик обрезает название и URL', () => {
  expect(toDraft({ ...emptyForm(), title: ' A ', url: ' https://x ' })).toMatchObject({ title: 'A', url: 'https://x' });
});
