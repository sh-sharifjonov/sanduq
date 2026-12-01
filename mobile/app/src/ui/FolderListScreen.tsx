import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import type { FolderNode, VaultEntry } from '../../../core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { buildListView, pathLabelOfEntry } from '../services/vaultView';
import { secretClipboard } from '../services/clipboard';
import { useUiStore } from '../store/uiStore';
import { Avatar, Body, Card, Screen, SectionLabel, Title, Txt } from './components';
import { Icon } from './Icon';
import { Wordmark } from './Brand';
import { Chip, IconButton, PromptModal, Toast, confirmDialog, useToast } from './widgets';
import { COPIED_TEXT } from './GeneratorPanel';
import { fontFamily, initialOf, radius, useTheme } from './theme';
import { syncController, useSyncStatus } from '../sync/runtime';
import { SyncStatusBadge } from './SyncStatus';
import { syncDetailText } from './syncText';

type Prompt = { kind: 'new' } | { kind: 'rename' } | null;

/** Список: корень (folderId = '') или папка. Навигация проваливанием — каждая папка отдельным экраном. */
export function FolderListScreen({ folderId }: { folderId: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  const { addFolder, renameFolder, deleteFolder, deleteEntry } = useVaultStore.getState();
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const [refreshing, setRefreshing] = useState(false);

  const rev = useVaultStore((s) => s.rev);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => (vault ? buildListView(vault, folderId, query, tag) : null), [vault, folderId, query, tag, rev]);
  const rows = useMemo(() => (view ? listRows(view.entries, view.searching) : []), [view]);
  if (!vault || !view) return <Screen><Body muted>Папка не найдена.</Body></Screen>;

  const isRoot = folderId === '';

  // Pull-to-refresh: синк по требованию. Без входа / настройки — объяснение вместо молчаливого сброса.
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncController.refresh();
      const { indicator } = useSyncStatus.getState();
      if (indicator === 'notConfigured' || indicator === 'signedOut') showToast(syncDetailText[indicator]!);
    } finally { setRefreshing(false); }
  };

  const submitPrompt = async (name: string) => {
    const r = prompt?.kind === 'rename' ? await renameFolder(folderId, name) : await addFolder(name, folderId);
    if (r.ok) { setPrompt(null); setPromptError(null); } else setPromptError(r.message);
  };

  const folderMenu = () => Alert.alert(view.title, undefined, [
    { text: 'Переименовать', onPress: () => { setPromptError(null); setPrompt({ kind: 'rename' }); } },
    { text: 'Удалить', style: 'destructive', onPress: () => confirmDialog(
      `Удалить папку «${view.title}»?`,
      `Записи и подпапки не удалятся — они переедут в «${view.parentName}».`,
      'Удалить',
      async () => {
        const r = await deleteFolder(folderId);
        if (r.ok) router.back(); else showToast(r.message);
      }) },
    { text: 'Отмена', style: 'cancel' },
  ]);

  const entryMenu = (e: VaultEntry) => Alert.alert(e.title, undefined, [
    { text: 'Правка', onPress: () => router.push({ pathname: '/vault/entry/edit', params: { id: e.id } }) },
    { text: 'Переместить', onPress: () => {
      useUiStore.getState().requestFolderPick({
        selected: e.folderId,
        onPick: async (target) => {
          const r = await useVaultStore.getState().moveEntry(e.id, target);
          if (!r.ok) showToast(r.message);
        },
      });
      router.push('/vault/pick-folder');
    } },
    { text: 'Удалить', style: 'destructive', onPress: () => confirmDialog(
      `Удалить «${e.title}»?`, 'Это действие синхронизируется на все устройства.', 'Удалить',
      async () => { const r = await deleteEntry(e.id); if (!r.ok) showToast(r.message); }) },
    { text: 'Отмена', style: 'cancel' },
  ]);

  const copy = (e: VaultEntry) => { void secretClipboard.copy(e.password); showToast(COPIED_TEXT); };

  const header = (
    <View style={{ gap: 12 }}>
      <View style={s.headerRow}>
        {!isRoot ? <IconButton icon="back" label="Назад" onPress={() => router.back()} /> : null}
        <View style={{ flex: 1, alignItems: 'flex-start', gap: 4 }}>
          {isRoot ? <Wordmark /> : <Title>{view.title}</Title>}
        </View>
        {isRoot ? <SyncStatusBadge /> : null}
        {!isRoot ? <IconButton icon="more" label="Меню папки" onPress={folderMenu} /> : null}
        {!isRoot ? <IconButton icon="plus" label="Новая запись"
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: { folder: folderId } })} /> : null}
      </View>
      <View style={[s.search, { backgroundColor: t.panel, borderColor: t.borderStrong }]}>
        <Icon name="search" color={t.muted} />
        <TextInput
          accessibilityLabel="Поиск" placeholder="Поиск по всему хранилищу" placeholderTextColor={t.muted}
          selectionColor={t.accentText} value={query} onChangeText={setQuery} returnKeyType="search"
          autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
          style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
      </View>
      {view.tags.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {view.tags.map((x) => (
            <Chip key={x.tag} label={`#${x.tag}`} active={tag === x.tag}
              accessibilityLabel={`Тег ${x.tag}`} onPress={() => setTag(tag === x.tag ? null : x.tag)} />
          ))}
        </ScrollView>
      ) : null}
      {view.subfolders.map((n) => <FolderRow key={n.folder.id} node={n} />)}
      {!view.searching && tag === null ? (
        <Pressable accessibilityRole="button" onPress={() => { setPromptError(null); setPrompt({ kind: 'new' }); }}>
          <Txt weight="semibold" size={16} tone="accent" style={{ paddingVertical: 6 }}>＋ Новая папка</Txt>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={rows}
        keyExtractor={(r) => (r.kind === 'letter' ? `letter:${r.letter}` : r.entry.id)}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        contentContainerStyle={{ paddingBottom: 110 }}
        ListEmptyComponent={<Body muted>{view.searching || tag !== null ? 'Ничего не найдено.' : 'Записей пока нет.'}</Body>}
        renderItem={({ item: r }) => r.kind === 'letter' ? <SectionLabel>{r.letter}</SectionLabel> : (
          <EntryRow
            entry={r.entry} first={r.first} last={r.last}
            path={view.searching ? pathLabelOfEntry(vault, r.entry) : null}
            onOpen={() => router.push({ pathname: '/vault/entry/[id]', params: { id: r.entry.id } })}
            onMenu={() => entryMenu(r.entry)} onCopy={() => copy(r.entry)} />
        )}
      />
      <Toast text={toast} />
      <PromptModal
        visible={prompt !== null}
        title={prompt?.kind === 'rename' ? 'Переименовать папку' : 'Новая папка'}
        initial={prompt?.kind === 'rename' ? view.title : ''}
        confirmLabel={prompt?.kind === 'rename' ? 'Переименовать' : 'Создать'}
        error={promptError}
        onSubmit={(v) => void submitPrompt(v)}
        onCancel={() => setPrompt(null)} />
    </Screen>
  );
}

type Row = { kind: 'letter'; letter: string } | { kind: 'entry'; entry: VaultEntry; first: boolean; last: boolean };

/** Записи списка: без поиска — по алфавиту с буквами-группами; в поиске — плоско, порядок поиска сохраняется. */
function listRows(entries: VaultEntry[], searching: boolean): Row[] {
  if (searching) return entries.map((entry, i) => ({ kind: 'entry', entry, first: i === 0, last: i === entries.length - 1 }));
  const sorted = [...entries].sort((a, b) => a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' }));
  const rows: Row[] = [];
  sorted.forEach((entry, i) => {
    const letter = initialOf(entry.title);
    const first = i === 0 || initialOf(sorted[i - 1]!.title) !== letter;
    const last = i === sorted.length - 1 || initialOf(sorted[i + 1]!.title) !== letter;
    if (first) rows.push({ kind: 'letter', letter });
    rows.push({ kind: 'entry', entry, first, last });
  });
  return rows;
}

function EntryRow({ entry, first, last, path, onOpen, onMenu, onCopy }:
  { entry: VaultEntry; first: boolean; last: boolean; path: string | null; onOpen: () => void; onMenu: () => void; onCopy: () => void }) {
  const t = useTheme();
  return (
    <View style={[s.entry, { backgroundColor: t.panel, borderColor: t.border },
      first && s.entryFirst, last ? s.entryLast : { borderBottomColor: t.border }]}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={entry.title} onPress={onOpen} onLongPress={onMenu}
        style={s.entryMain}>
        <Avatar title={entry.title} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="semibold" size={16} numberOfLines={1}>{entry.title}</Txt>
          {path !== null ? <Txt size={13} tone="muted" numberOfLines={1}>{path}</Txt> : null}
          {entry.username ? <Txt size={13} tone="muted" numberOfLines={1}>{entry.username}</Txt> : null}
        </View>
      </Pressable>
      <IconButton icon="key" soft={false} label={`Копировать пароль: ${entry.title}`} onPress={onCopy} />
    </View>
  );
}

function FolderRow({ node }: { node: FolderNode }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`Папка ${node.folder.name}, записей: ${node.totalEntryCount}`}
      onPress={() => router.push({ pathname: '/vault/folder/[id]', params: { id: node.folder.id } })}>
      <Card style={s.folder}>
        <View style={[s.folderIcon, { backgroundColor: t.accentSoft }]}><Icon name="folder" color={t.accentText} /></View>
        <Txt weight="medium" size={16} style={{ flex: 1 }} numberOfLines={1}>{node.folder.name}</Txt>
        <Txt size={14} tone="muted">{node.totalEntryCount}</Txt>
        <Icon name="chevron" color={t.muted} size={18} />
      </Card>
    </Pressable>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingHorizontal: 16, borderRadius: radius.sheet, borderWidth: 1 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
  folder: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  folderIcon: { width: 38, height: 38, borderRadius: radius.tileSm, alignItems: 'center', justifyContent: 'center' },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 12, paddingRight: 6, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  entryFirst: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  entryLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  entryMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});
