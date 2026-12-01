// Одноразовые запросы между экранами (модальные выборы). Не персистится, секретов не хранит
// Не персистится, секретов не хранит.
import { create } from 'zustand';

export interface FolderPickRequest {
  selected: string;
  onPick: (folderId: string) => void;
}

interface UiState {
  folderPick: FolderPickRequest | null;
  requestFolderPick(r: FolderPickRequest): void;
  clearFolderPick(): void;
}

export const useUiStore = create<UiState>((set) => ({
  folderPick: null,
  requestFolderPick: (folderPick) => set({ folderPick }),
  clearFolderPick: () => set({ folderPick: null }),
}));
