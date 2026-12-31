import React, { useEffect, useRef } from 'react';
import { useUiStore } from '../store/uiStore';
import { useVaultStore } from '../store/vaultStore';
import { pathLabelOfEntry } from '../services/vaultView';
import { EntryView } from './EntryView';
import { EntryEditor } from './EntryEditor';
import { FolderPicker } from './FolderPicker';
import { Sheet } from './Sheet';
import { PageFrame } from './motion';
import { VersionsPage } from './Versions';
import { useTheme } from './theme';

/**
 * Слои хранилища поверх экранов, в порядке открытия: карточка записи (лист, экран 02), редактор (страница снизу, экран 03),
 * выбор папки (лист, экран 11), прошлые версии из Drive (страница). Открываются через uiStore; блокировка размонтирует layout и закрывает все слои.
 */
export function VaultLayers() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const entryId = useUiStore((s) => s.entryId);
  const editor = useUiStore((s) => s.editor);
  const folderPick = useUiStore((s) => s.folderPick);
  const versions = useUiStore((s) => s.versions);
  // Пока слой уезжает, в нём остаётся то, что было открыто. `key` — другая запись открывается с чистым состоянием (пароль скрыт).
  const lastEntry = useRef(entryId);
  if (entryId) lastEntry.current = entryId;
  const lastEditor = useRef(editor);
  if (editor) lastEditor.current = editor;
  useEffect(() => () => useUiStore.getState().reset(), []);

  const entry = lastEntry.current && vault ? vault.find(lastEntry.current) : undefined;
  return (
    <>
      <Sheet visible={entryId !== null} onClose={() => useUiStore.getState().closeEntry()}
        title={vault && entry ? pathLabelOfEntry(vault, entry) : undefined}>
        {lastEntry.current ? <EntryView key={lastEntry.current} id={lastEntry.current} /> : null}
      </Sheet>
      <PageFrame visible={editor !== null} background={t.bg}>
        {lastEditor.current ? <EntryEditor key={lastEditor.current.id ?? 'new'} id={lastEditor.current.id} folder={lastEditor.current.folder} /> : null}
      </PageFrame>
      <Sheet visible={folderPick !== null} onClose={() => useUiStore.getState().clearFolderPick()} title="Папка">
        <FolderPicker />
      </Sheet>
      <PageFrame visible={versions} background={t.bg}>
        <VersionsPage />
      </PageFrame>
    </>
  );
}
