// Какие слои открыты поверх экранов хранилища (карточка записи, редактор, выбор папки). Не персистится, секретов не хранит.
import { create } from 'zustand';

export interface FolderPickRequest {
  selected: string;
  onPick: (folderId: string) => void;
}

/** Редактор: без `id` — новая запись (`folder` — папка по умолчанию), с `id` — правка. */
export interface EditorRequest { id?: string; folder?: string }

interface UiState {
  entryId: string | null;
  editor: EditorRequest | null;
  folderPick: FolderPickRequest | null;
  openEntry(id: string): void;
  closeEntry(): void;
  openEditor(r: EditorRequest): void;
  closeEditor(): void;
  requestFolderPick(r: FolderPickRequest): void;
  clearFolderPick(): void;
  /** Блокировка: все слои закрываются, чтобы после входа не всплыла прежняя запись. */
  reset(): void;
}

export const useUiStore = create<UiState>((set) => ({
  entryId: null,
  editor: null,
  folderPick: null,
  openEntry: (entryId) => set({ entryId }),
  closeEntry: () => set({ entryId: null }),
  openEditor: (editor) => set({ editor }),
  closeEditor: () => set({ editor: null }),
  requestFolderPick: (folderPick) => set({ folderPick }),
  clearFolderPick: () => set({ folderPick: null }),
  reset: () => set({ entryId: null, editor: null, folderPick: null }),
}));
