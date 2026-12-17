import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { useRecents } from '../store/recentsStore';
import { useFavorites } from '../store/favoritesStore';
import { buildHomeView, recordsWord, resolveRecents, type FolderChip, type ListRow } from '../services/homeModel';
import { pathLabelOfEntry } from '../services/vaultView';
import { secretClipboard } from '../services/clipboard';
import { Tap, Avatar, Body, Screen, Txt } from './components';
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
type EntryItem = Extract<ListRow, { kind: 'entry' }>;

/** Главная по дизайну 3.0: поиск и замок вверху, сводка, чипы папок, «Недавние», список одной карточкой, нижняя панель. */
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
  // Список — только записи: буквенные заголовки из дизайна 3.0 не показываются.
  const entries = useMemo(() => (view ? view.rows.filter((r): r is EntryItem => r.kind === 'entry') : []), [view]);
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
      <View style={s.topRow}>
        <View style={[s.search, { backgroundColor: t.panel }]}>
          <Icon name="search" color={t.muted} size={17} strokeWidth={2.2} />
          <TextInput
            accessibilityLabel="Поиск" placeholder="Поиск в хранилище" placeholderTextColor={t.muted}
            selectionColor={t.accentText} value={query} onChangeText={setQuery} returnKeyType="search"
            autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
        </View>
        <IconButton icon="lock" label="Заблокировать"
          onPress={() => { useVaultStore.getState().lock(); router.replace('/'); }} />
      </View>

      {!view.searching ? (
        <View style={[s.hero, { backgroundColor: t.hero }]}>
          <View style={s.heroTop}>
            <Txt size={14} weight="medium" style={{ color: t.heroMute }}>Моё хранилище</Txt>
            <SyncStatusBadge />
          </View>
          <Txt weight="bold" size={46} style={{ color: t.onHero, letterSpacing: -1.5, lineHeight: 52 }}>
            {String(view.total)}
            <Txt size={18} weight="semibold" style={{ color: t.heroMute, letterSpacing: 0 }}> {recordsWord(view.total)}</Txt>
          </Txt>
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

      {!view.searching && recents.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Txt weight="bold" size={16} style={s.sectionTitle}>Недавние</Txt>
          <View style={[s.card, { backgroundColor: t.panel }]}>
            {recents.map((e, i) => (
              <EntryRow key={e.id} entry={e} first={i === 0} last={i === recents.length - 1} path={null}
                onOpen={() => open(e)} onMenu={() => entryMenu(e)} onCopy={() => copyPassword(e)} />
            ))}
          </View>
        </View>
      ) : null}

      {entries.length > 0 ? (
        <View style={s.sectionHead}>
          <Txt weight="bold" size={16}>{view.searching ? 'Найдено' : 'Все по алфавиту'}</Txt>
          <Txt weight="semibold" size={13} tone="muted">{String(entries.length)}</Txt>
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          data={entries}
          keyExtractor={(r) => r.entry.id}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          contentContainerStyle={{ paddingBottom: 110 }}
          ListEmptyComponent={<Body muted>{view.searching || favoritesOnly || folderId !== '' ? 'Ничего не найдено.' : 'Записей пока нет.'}</Body>}
          renderItem={({ item: r, index }) => (
            <SwipeRow label="Логин" onSwipe={() => copyLogin(r.entry)}>
              <EntryRow
                entry={r.entry} first={index === 0} last={index === entries.length - 1}
                path={view.searching ? pathLabelOfEntry(vault, r.entry) : null}
                onOpen={() => open(r.entry)} onMenu={() => entryMenu(r.entry)} onCopy={() => copyPassword(r.entry)} />
            </SwipeRow>
          )}
        />
      </KeyboardAvoidingView>
      <View style={[s.nav, { backgroundColor: t.nav, shadowColor: t.shadow }]}>
        <Tap accessibilityRole="tab" accessibilityLabel="Записи" accessibilityState={{ selected: true }} style={s.navItem}>
          <Icon name="list" color={t.accent} size={22} strokeWidth={2} />
          <Txt size={10} weight="semibold" style={{ color: t.accent }}>Записи</Txt>
        </Tap>
        <Tap accessibilityRole="button" accessibilityLabel="Новая запись"
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: view.folderId ? { folderId: view.folderId } : {} })}
          style={[s.add, { backgroundColor: t.accent, shadowColor: t.accentShadow }]}>
          <Icon name="plus" color={t.onAccent} size={26} strokeWidth={2.5} />
        </Tap>
        <Tap accessibilityRole="tab" accessibilityLabel="Ещё" onPress={() => router.push('/vault/settings')} style={s.navItem}>
          <Icon name="more" color={t.navIcon} size={22} strokeWidth={2.2} />
          <Txt size={10} weight="semibold" style={{ color: t.navIcon }}>Ещё</Txt>
        </Tap>
      </View>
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
      <Tap
        accessibilityRole="button" accessibilityLabel={entry.title} onPress={onOpen} onLongPress={onMenu}
        style={s.entryMain}>
        <Avatar title={entry.title} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="semibold" size={16} numberOfLines={1}>{entry.title}</Txt>
          {path !== null ? <Txt size={13} tone="muted" numberOfLines={1}>{path}</Txt> : null}
          {entry.username ? <Txt size={13} tone="muted" numberOfLines={1}>{entry.username}</Txt> : null}
        </View>
      </Tap>
      <IconButton icon="copy" label={`Копировать пароль: ${entry.title}`} onPress={onCopy} />
    </View>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 16, borderRadius: radius.pill },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  hero: { borderRadius: radius.button, paddingHorizontal: 20, paddingVertical: 18, gap: 6 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chips: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  sectionTitle: { paddingHorizontal: 6 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 6 },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  nav: {
    position: 'absolute', left: 16, right: 16, bottom: 12, height: 68, borderRadius: 34,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 6,
    shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.25, shadowRadius: 30, elevation: 8,
  },
  navItem: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', gap: 3 },
  add: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 1, shadowRadius: 16, elevation: 6 },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 14, paddingRight: 8 },
  entryFirst: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  entryLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  entryMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
});
