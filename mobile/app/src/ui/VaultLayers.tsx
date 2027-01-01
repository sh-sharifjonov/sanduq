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
import { OtpAddPage } from './OtpAdd';
import { useTheme } from './theme';

/**
 * Слои хранилища поверх экранов, в порядке открытия: карточка записи (лист, экран 02), редактор (страница снизу, экран 03),
 * выбор папки (лист, экран 11), прошлые версии из Drive и добавление кода 2FA (страницы). Открываются через uiStore; блокировка размонтирует layout и закрывает все слои.
 */
export function VaultLayers() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const entryId = useUiStore((s) => s.entryId);
  const editor = useUiStore((s) => s.editor);
  const folderPick = useUiStore((s) => s.folderPick);
  const versions = useUiStore((s) => s.versions);
  const otpAdd = useUiStore((s) => s.otpAdd);
  // Пока слой уезжает, в нём остаётся то, что было открыто. `key` — другая запись открывается с чистым состоянием (пароль скрыт).
  const lastEntry = useRef(entryId);
  if (entryId) lastEntry.current = entryId;
  const lastEditor = useRef(editor);
  if (editor) lastEditor.current = editor;
  const lastOtpAdd = useRef(otpAdd);
  if (otpAdd) lastOtpAdd.current = otpAdd;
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
      <PageFrame visible={otpAdd !== null} background={t.bg}>
        {lastOtpAdd.current ? <OtpAddPage source={lastOtpAdd.current} /> : null}
      </PageFrame>
    </>
  );
}
