// Модель формы редактора записи: чистые функции без UI. Тегов нет (ADR 0008, решение 9): поле `tags` записи v1
// форма не трогает — при правке запись собирается как { ...existing, ...draft }.
import type { VaultEntry } from '../../../../packages/core/src/sanduq';

export interface EntryForm {
  title: string;
  folderId: string;
  username: string;
  password: string;
  url: string;
  notes: string;
}

export const emptyForm = (folderId = ''): EntryForm =>
  ({ title: '', folderId, username: '', password: '', url: '', notes: '' });

export const formFromEntry = (e: VaultEntry): EntryForm => ({
  title: e.title, folderId: e.folderId, username: e.username, password: e.password, url: e.url, notes: e.notes,
});

export const isDirty = (a: EntryForm, b: EntryForm): boolean =>
  a.title !== b.title || a.folderId !== b.folderId || a.username !== b.username || a.password !== b.password
  || a.url !== b.url || a.notes !== b.notes;

export const canSave = (f: EntryForm): boolean => f.title.trim().length > 0;

export const toDraft = (f: EntryForm) => ({
  title: f.title.trim(), folderId: f.folderId, username: f.username, password: f.password,
  url: f.url.trim(), notes: f.notes,
});
