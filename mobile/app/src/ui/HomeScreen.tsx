import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { useRecents } from '../store/recentsStore';
import { useFavorites } from '../store/favoritesStore';
import { buildHomeView, resolveRecents, type FolderChip } from '../services/homeModel';
import { pathLabelOfEntry } from '../services/vaultView';
import { secretClipboard } from '../services/clipboard';
import { Avatar, Body, Screen, SectionLabel, Txt } from './components';
import { Icon } from './Icon';
import { Chip, IconButton, PromptModal, Toast, confirmDialog, useToast } from './widgets';
import { COPIED_TEXT } from '../services/clipboard';
import { SwipeRow } from './SwipeRow';
import { fontFamily, radius, useTheme } from './theme';
import { syncController, useSyncStatus } from '../sync/runtime';
import { SyncStatusBadge } from './SyncStatus';
import { syncDetailText } from './syncText';

export const LOGIN_COPIED_TEXT = 'Логин скопирован';

type Prompt = { kind: 'new'; parentId: string } | { kind: 'rename'; id: string; name: string } | null;

/** Главная: недавние, чипы папок (фильтр, без перехода по экранам), список A–Z, поиск и «+» внизу. */
export function HomeScreen() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  const rev = useVaultStore((s) => s.rev);
  const recentIds = useRecents((s) => s.ids);
  const favoriteIds = useFavorites((s) => s.ids);
  const [query, setQuery] = useState('');
  const [folderId, setFolderId] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void useRecents.getState().load();
    void useFavorites.getState().load();
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(
    () => (vault ? buildHomeView(vault, folderId, query, { ids: favoriteIds, only: favoritesOnly }) : null),
    [vault, folderId, query, favoritesOnly, favoriteIds, rev],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recents = useMemo(() => (vault ? resolveRecents(vault, recentIds) : []), [vault, recentIds, rev]);
  if (!vault || !view) return <Screen><Body muted>Хранилище заблокировано.</Body></Screen>;

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncController.refresh();
      const { indicator } = useSyncStatus.getState();
      if (indicator === 'notConfigured' || indicator === 'signedOut') showToast(syncDetailText[indicator]!);
    } finally { setRefreshing(false); }
  };

  const touch = (id: string) => { void useRecents.getState().touch(id); };
  const open = (e: VaultEntry) => {
    touch(e.id);
    router.push({ pathname: '/vault/entry/[id]', params: { id: e.id } });
  };
  const copyPassword = (e: VaultEntry) => {
    if (!e.password) { showToast('У записи нет пароля'); return; }
    touch(e.id); void secretClipboard.copy(e.password); showToast(COPIED_TEXT);
  };
  const copyLogin = (e: VaultEntry) => {
    if (!e.username) { showToast('У записи нет логина'); return; }
    touch(e.id); void secretClipboard.copy(e.username); showToast(LOGIN_COPIED_TEXT);
  };

  const submitPrompt = async (name: string) => {
    if (!prompt) return;
    const { renameFolder, addFolder } = useVaultStore.getState();
    const r = prompt.kind === 'rename' ? await renameFolder(prompt.id, name) : await addFolder(name, prompt.parentId);
    if (r.ok) { setPrompt(null); setPromptError(null); } else setPromptError(r.message);
  };

  const chipMenu = (c: FolderChip) => Alert.alert(c.name, undefined, [
    { text: 'Новая подпапка', onPress: () => { setPromptError(null); setPrompt({ kind: 'new', parentId: c.id }); } },
    { text: 'Переименовать', onPress: () => { setPromptError(null); setPrompt({ kind: 'rename', id: c.id, name: c.name }); } },
    { text: 'Удалить', style: 'destructive', onPress: () => {
      const parent = vault.pathOf(c.id).slice(-2, -1)[0]?.name ?? 'корень';
      confirmDialog(`Удалить папку «${c.name}»?`, `Записи и подпапки не удалятся — они переедут в «${parent}».`, 'Удалить', async () => {
        const r = await useVaultStore.getState().deleteFolder(c.id);
        if (r.ok) { if (view.selectedPath.includes(c.id)) setFolderId(''); } else showToast(r.message);
      });
    } },
    { text: 'Отмена', style: 'cancel' },
  ]);

  const entryMenu = (e: VaultEntry) => {
    const isFav = favoriteIds.includes(e.id);
    Alert.alert(e.title, undefined, [
      { text: 'Изменить', onPress: () => router.push({ pathname: '/vault/entry/edit', params: { id: e.id } }) },
      { text: isFav ? 'Убрать из избранного' : 'В избранное', onPress: () => { void useFavorites.getState().toggle(e.id); } },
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
        async () => { const r = await useVaultStore.getState().deleteEntry(e.id); if (!r.ok) showToast(r.message); }) },
      { text: 'Отмена', style: 'cancel' },
    ]);
  };

  const header = (
    <View style={{ gap: 14 }}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}><Txt accessibilityRole="header" weight="bold" size={32} style={s.title}>Записи</Txt></View>
        <SyncStatusBadge />
        <Pressable accessibilityRole="button" accessibilityLabel="Настройки" hitSlop={4}
          onPress={() => router.push('/vault/settings')}
          style={[s.headerAvatar, { backgroundColor: t.accentSoft }]}>
          <Icon name="person" color={t.accentText} size={18} strokeWidth={2.2} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Заблокировать" hitSlop={4}
          onPress={() => { useVaultStore.getState().lock(); router.replace('/'); }}
          style={[s.headerAvatar, { backgroundColor: t.accentSoft }]}>
          <Icon name="lock" color={t.accentText} size={17} strokeWidth={2.2} />
        </Pressable>
      </View>

      {!view.searching && recents.length > 0 ? (
        <View style={{ gap: 6 }}>
          <SectionLabel>Недавние</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.recents}>
            {recents.map((e) => (
              <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={`Недавняя запись ${e.title}`}
                onPress={() => open(e)} onLongPress={() => entryMenu(e)}
                style={[s.recent, { backgroundColor: t.panel }]}>
                <Avatar title={e.title} size={40} />
                <Txt size={12} numberOfLines={1} style={s.recentTitle}>{e.title}</Txt>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {!view.searching ? (
        <View style={{ gap: 8 }}>
          {view.chipRows.map((row, depth) => (
            <ScrollView key={depth} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips}>
              {depth === 0 ? (
                <>
                  <Chip label={`Все · ${view.total}`} accessibilityLabel="Все папки"
                    active={!favoritesOnly && view.folderId === ''} onPress={() => { setFavoritesOnly(false); setFolderId(''); }} />
                  <Chip label="★" accessibilityLabel="Избранное" active={favoritesOnly}
                    onPress={() => { setFavoritesOnly((v) => !v); setQuery(''); }} />
                </>
              ) : null}
              {row.map((c) => (
                <Chip key={c.id} label={`${c.name} · ${c.count}`} accessibilityLabel={`Папка ${c.name}, записей: ${c.count}`}
                  active={!favoritesOnly && view.selectedPath[depth] === c.id} onLongPress={() => chipMenu(c)}
                  onPress={() => {
                    setFavoritesOnly(false);
                    setFolderId(view.selectedPath[depth] === c.id ? (depth === 0 ? '' : view.selectedPath[depth - 1]!) : c.id);
                  }} />
              ))}
              {depth === 0 ? <Chip label="＋" accessibilityLabel="Новая папка" onPress={() => { setPromptError(null); setPrompt({ kind: 'new', parentId: '' }); }} /> : null}
            </ScrollView>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          data={view.rows}
          keyExtractor={(r) => (r.kind === 'letter' ? `letter:${r.letter}` : r.entry.id)}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          contentContainerStyle={{ paddingBottom: 12 }}
          ListEmptyComponent={<Body muted>{view.searching || favoritesOnly || folderId !== '' ? 'Ничего не найдено.' : 'Записей пока нет.'}</Body>}
          renderItem={({ item: r }) => r.kind === 'letter' ? <SectionLabel>{r.letter}</SectionLabel> : (
            <SwipeRow label="Логин" onSwipe={() => copyLogin(r.entry)}>
              <EntryRow
                entry={r.entry} first={r.first} last={r.last}
                path={view.searching ? pathLabelOfEntry(vault, r.entry) : null}
                onOpen={() => open(r.entry)} onMenu={() => entryMenu(r.entry)} onCopy={() => copyPassword(r.entry)} />
            </SwipeRow>
          )}
        />
        <View style={[s.bottom, { backgroundColor: t.chrome, borderTopColor: t.border }]}>
          <View style={[s.search, { backgroundColor: t.sunken }]}>
            <Icon name="search" color={t.muted} size={17} strokeWidth={2.2} />
            <TextInput
              accessibilityLabel="Поиск" placeholder="Поиск по всему хранилищу" placeholderTextColor={t.muted}
              selectionColor={t.accentText} value={query} onChangeText={setQuery} returnKeyType="search"
              autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
              style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Новая запись"
            onPress={() => router.push({ pathname: '/vault/entry/edit', params: view.folderId ? { folderId: view.folderId } : {} })}
            style={[s.add, { backgroundColor: t.accent, shadowColor: t.accentShadow }]}>
            <Icon name="plus" color={t.onAccent} size={22} strokeWidth={2.5} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      <Toast text={toast} />
      <PromptModal
        visible={prompt !== null}
        title={prompt?.kind === 'rename' ? 'Переименовать папку' : 'Новая папка'}
        initial={prompt?.kind === 'rename' ? prompt.name : ''}
        confirmLabel={prompt?.kind === 'rename' ? 'Переименовать' : 'Создать'}
        error={promptError}
        onSubmit={(v) => void submitPrompt(v)}
        onCancel={() => setPrompt(null)} />
    </Screen>
  );
}

function EntryRow({ entry, first, last, path, onOpen, onMenu, onCopy }:
  { entry: VaultEntry; first: boolean; last: boolean; path: string | null; onOpen: () => void; onMenu: () => void; onCopy: () => void }) {
  const t = useTheme();
  return (
    <View style={[s.entry, { backgroundColor: t.panel, borderTopColor: t.line, borderTopWidth: first ? 0 : 1 },
      first && s.entryFirst, last && s.entryLast]}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={entry.title} onPress={onOpen} onLongPress={onMenu}
        style={s.entryMain}>
        <Avatar title={entry.title} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="medium" size={15} numberOfLines={1}>{entry.title}</Txt>
          {path !== null ? <Txt size={13} tone="muted" numberOfLines={1}>{path}</Txt> : null}
          {entry.username ? <Txt size={13} tone="muted" numberOfLines={1}>{entry.username}</Txt> : null}
        </View>
      </Pressable>
      <IconButton icon="copy" label={`Копировать пароль: ${entry.title}`} onPress={onCopy} />
    </View>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { letterSpacing: -0.96 },
  headerAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  recents: { gap: 8, paddingRight: 8 },
  recent: { width: 78, alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 2, borderRadius: radius.card },
  recentTitle: { maxWidth: 70, textAlign: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: -18, marginBottom: -14, marginTop: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 14, borderRadius: radius.field },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
  add: { width: 46, height: 46, borderRadius: radius.fab, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 1, shadowRadius: 16, elevation: 6 },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 14, paddingRight: 8 },
  entryFirst: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  entryLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  entryMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
});
