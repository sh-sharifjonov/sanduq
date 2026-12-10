import { addTags, canSave, emptyForm, formFromEntry, isDirty, removeTag, suggestTags, toDraft } from '../src/services/entryForm';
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

test('isDirty замечает любое изменение, включая теги', () => {
  const a = formFromEntry(entry);
  expect(isDirty(a, formFromEntry(entry))).toBe(false);
  expect(isDirty(a, { ...a, notes: 'x' })).toBe(true);
  expect(isDirty(a, { ...a, tags: ['dev', 'x'] })).toBe(true);
  expect(isDirty(a, { ...a, folderId: '' })).toBe(true);
});

test('теги: запятые и пробелы, нормализация, без дублей', () => {
  expect(addTags(['dev'], 'Work, 2FA  dev')).toEqual(['dev', 'work', '2fa']);
  expect(removeTag(['a', 'b'], 'a')).toEqual(['b']);
  expect(suggestTags([{ tag: 'dev' }, { tag: 'devops' }, { tag: 'bank' }], ['dev'], 'de')).toEqual(['devops']);
});

test('черновик обрезает название и URL', () => {
  expect(toDraft({ ...emptyForm(), title: ' A ', url: ' https://x ' })).toMatchObject({ title: 'A', url: 'https://x' });
});
