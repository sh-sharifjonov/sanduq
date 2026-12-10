// Модель формы редактора записи: чистые функции без UI.
import { MAX_TAG_LENGTH, normalizeTags, type VaultEntry } from '../../../../packages/core/src/sanduq';

export interface EntryForm {
  title: string;
  folderId: string;
  username: string;
  password: string;
  url: string;
  tags: string[];
  notes: string;
}

export const emptyForm = (folderId = ''): EntryForm =>
  ({ title: '', folderId, username: '', password: '', url: '', tags: [], notes: '' });

export const formFromEntry = (e: VaultEntry): EntryForm => ({
  title: e.title, folderId: e.folderId, username: e.username, password: e.password,
  url: e.url, tags: [...e.tags], notes: e.notes,
});

export const isDirty = (a: EntryForm, b: EntryForm): boolean =>
  a.title !== b.title || a.folderId !== b.folderId || a.username !== b.username || a.password !== b.password
  || a.url !== b.url || a.notes !== b.notes || a.tags.join('\u0000') !== b.tags.join('\u0000');

export const canSave = (f: EntryForm): boolean => f.title.trim().length > 0;

/** Добавить теги из ввода (через запятую/пробел); нормализация и дубли — как в ядре. */
export function addTags(tags: string[], input: string): string[] {
  const parts = input.split(/[,\s]+/).filter(Boolean).map((t) => t.slice(0, MAX_TAG_LENGTH));
  return normalizeTags([...tags, ...parts]);
}

export const removeTag = (tags: string[], tag: string): string[] => tags.filter((t) => t !== tag);

/** Подсказки: теги хранилища, содержащие ввод, без уже выбранных. */
export function suggestTags(all: { tag: string }[], chosen: string[], input: string, limit = 6): string[] {
  const q = input.trim().toLowerCase();
  return all.map((t) => t.tag).filter((t) => !chosen.includes(t) && t.includes(q)).slice(0, limit);
}

export const toDraft = (f: EntryForm) => ({
  title: f.title.trim(), folderId: f.folderId, username: f.username, password: f.password,
  url: f.url.trim(), tags: f.tags, notes: f.notes,
});
