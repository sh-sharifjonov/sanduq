// Какие слои открыты поверх экранов хранилища (карточка записи, редактор, выбор папки). Не персистится, секретов не хранит.
import { create } from 'zustand';

export interface FolderPickRequest {
  selected: string;
  onPick: (folderId: string) => void;
}

/** Редактор: без `id` — новая запись (`folder` — папка по умолчанию), с `id` — правка. */
export interface EditorRequest { id?: string; folder?: string }

/** Что подсказать на странице добавления кода: QR-код сайта или экспорт Google Authenticator. Прочитает она любой. */
export type OtpSource = 'site' | 'google';

export type VaultTab = 'records' | 'codes' | 'more';

interface UiState {
  /** Вкладка экрана хранилища (нижняя панель): переключается на месте, как в diram, а не новым экраном. */
  tab: VaultTab;
  /** Папка, выбранная фильтром на «Записях»: «+» на панели создаёт запись в ней. */
  listFolder: string;
  setTab(tab: VaultTab): void;
  setListFolder(id: string): void;
  entryId: string | null;
  editor: EditorRequest | null;
  folderPick: FolderPickRequest | null;
  /** Страница «Прошлые версии». */
  versions: boolean;
  /** Страница «Добавить код» (ADR 0016). */
  otpAdd: OtpSource | null;
  openEntry(id: string): void;
  closeEntry(): void;
  openEditor(r: EditorRequest): void;
  closeEditor(): void;
  requestFolderPick(r: FolderPickRequest): void;
  clearFolderPick(): void;
  setVersions(open: boolean): void;
  setOtpAdd(source: OtpSource | null): void;
  /** Блокировка: все слои закрываются, чтобы после входа не всплыла прежняя запись. */
  reset(): void;
}

export const useUiStore = create<UiState>((set) => ({
  tab: 'records',
  listFolder: '',
  setTab: (tab) => set({ tab }),
  setListFolder: (listFolder) => set({ listFolder }),
  entryId: null,
  editor: null,
  folderPick: null,
  versions: false,
  otpAdd: null,
  openEntry: (entryId) => set({ entryId }),
  closeEntry: () => set({ entryId: null }),
  openEditor: (editor) => set({ editor }),
  closeEditor: () => set({ editor: null }),
  requestFolderPick: (folderPick) => set({ folderPick }),
  clearFolderPick: () => set({ folderPick: null }),
  setVersions: (versions) => set({ versions }),
  setOtpAdd: (otpAdd) => set({ otpAdd }),
  reset: () => set({ tab: 'records', listFolder: '', entryId: null, editor: null, folderPick: null, versions: false, otpAdd: null }),
}));
