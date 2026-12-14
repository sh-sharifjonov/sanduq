import { canSave, emptyForm, formFromEntry, isDirty, toDraft } from '../src/services/entryForm';
import type { VaultEntry } from '../../../packages/core/src/sanduq';

const entry: VaultEntry = {
  id: 'id', title: 'GH', username: 'u', password: 'p', url: 'https://github.com', folderId: 'f', notes: 'n',
  tags: ['dev'], createdAt: 1, updatedAt: 1, deleted: false,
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

test('тегов в форме нет (ADR 0008, решение 9): черновик не трогает поле tags записи v1', () => {
  const draft = toDraft(formFromEntry(entry));
  expect('tags' in draft).toBe(false);
  expect({ ...entry, ...draft }.tags).toEqual(['dev']);
});

test('черновик обрезает название и URL', () => {
  expect(toDraft({ ...emptyForm(), title: ' A ', url: ' https://x ' })).toMatchObject({ title: 'A', url: 'https://x' });
});
