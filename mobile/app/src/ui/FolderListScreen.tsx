import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { FolderNode, VaultEntry } from '../../../core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { buildListView, pathLabelOfEntry } from '../services/vaultView';
import { secretClipboard } from '../services/clipboard';
import { useUiStore } from '../store/uiStore';
import { Body, Field, Screen, Title } from './components';
import { Chip, IconButton, PromptModal, Toast, confirmDialog, useToast } from './widgets';
import { COPIED_TEXT } from './GeneratorPanel';
import { useTheme } from './theme';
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
        {!isRoot ? <IconButton glyph="‹" label="Назад" onPress={() => router.back()} /> : null}
        <View style={{ flex: 1 }}>
          <Title>{view.title}</Title>
          {isRoot ? <SyncStatusBadge /> : null}
        </View>
        {!isRoot ? <IconButton glyph="⋯" label="Меню папки" onPress={folderMenu} /> : null}
        {!isRoot ? <IconButton glyph="+" label="Новая запись"
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: { folder: folderId } })} /> : null}
      </View>
      <Field label="Поиск" placeholder="Поиск по всему хранилищу" value={query} onChangeText={setQuery}
        accessibilityLabel="Поиск" returnKeyType="search" />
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
          <Text style={{ color: t.accent, fontSize: 16, fontWeight: '600', paddingVertical: 6 }}>＋ Новая папка</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={view.entries}
        keyExtractor={(e) => e.id}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        contentContainerStyle={{ gap: 10, paddingBottom: 100 }}
        ListEmptyComponent={<Body muted>{view.searching || tag !== null ? 'Ничего не найдено.' : 'Записей пока нет.'}</Body>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button" accessibilityLabel={item.title}
            onPress={() => router.push({ pathname: '/vault/entry/[id]', params: { id: item.id } })}
            onLongPress={() => entryMenu(item)}
            style={[s.entry, { backgroundColor: t.panel }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{item.title}</Text>
              {view.searching ? <Text style={{ color: t.muted, fontSize: 13 }}>{pathLabelOfEntry(vault, item)}</Text> : null}
              {item.username ? <Text style={{ color: t.muted, fontSize: 14 }}>{item.username}</Text> : null}
            </View>
            <IconButton glyph="⧉" label={`Копировать пароль: ${item.title}`} onPress={() => copy(item)} />
          </Pressable>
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

function FolderRow({ node }: { node: FolderNode }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`Папка ${node.folder.name}, записей: ${node.totalEntryCount}`}
      onPress={() => router.push({ pathname: '/vault/folder/[id]', params: { id: node.folder.id } })}
      style={[s.entry, { backgroundColor: t.panel }]}>
      <Text style={{ fontSize: 18 }}>📁</Text>
      <Text style={{ color: t.text, fontSize: 17, flex: 1 }}>{node.folder.name}</Text>
      <Text style={{ color: t.muted, fontSize: 15 }}>{node.totalEntryCount}  ›</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 14 },
});
