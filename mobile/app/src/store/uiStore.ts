// Одноразовые запросы между экранами (модальные выборы). Не персистится, секретов не хранит
// кроме момента передачи сгенерированного пароля в колбэк.
import { create } from 'zustand';

export interface FolderPickRequest {
  selected: string;
  onPick: (folderId: string) => void;
}
export interface GeneratorRequest {
  onUse: (password: string) => void;
}

interface UiState {
  folderPick: FolderPickRequest | null;
  generator: GeneratorRequest | null;
  requestFolderPick(r: FolderPickRequest): void;
  clearFolderPick(): void;
  requestGenerator(r: GeneratorRequest): void;
  clearGenerator(): void;
}

export const useUiStore = create<UiState>((set) => ({
  folderPick: null,
  generator: null,
  requestFolderPick: (folderPick) => set({ folderPick }),
  clearFolderPick: () => set({ folderPick: null }),
  requestGenerator: (generator) => set({ generator }),
  clearGenerator: () => set({ generator: null }),
}));
