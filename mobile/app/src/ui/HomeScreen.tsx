import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, FlatList, Platform, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { useFavorites } from '../store/favoritesStore';
import { buildHomeView, recordsWord, type FolderChip } from '../services/homeModel';
import { pathLabel } from '../services/vaultView';
import { COPIED_TEXT, secretClipboard } from '../services/clipboard';
import { Button, Tap, Avatar, Body, Screen, Txt, useScrollPad } from './components';
import { Icon } from './Icon';
import { Chip, IconButton, PromptModal, Toast, actionMenu, confirmDialog, useToast } from './widgets';
import { SwipeRow } from './SwipeRow';
import { useAnimatedValue } from './motion';
import { fontFamily, radius, useTheme } from './theme';
import { syncController, useSyncStatus } from '../sync/runtime';
import { SyncStatusBadge } from './SyncStatus';
import { syncDetailText } from './syncText';
import { TextField } from './TextField';

export const LOGIN_COPIED_TEXT = 'Логин скопирован';
/** Android: место под кружок обновления между поиском и карточкой; на iOS его раздвигает сама система. */
const REFRESH_GAP = Platform.OS === 'android' ? 56 : 0;

type Prompt = { kind: 'new'; parentId: string } | { kind: 'rename'; id: string; name: string } | null;

/** Главная по дизайну 3.0: поиск и замок закреплены вверху; под ними обновление, сводка, чипы папок и список одной карточкой. */
export function HomeScreen() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  const rev = useVaultStore((s) => s.rev);
  const favoriteIds = useFavorites((s) => s.ids);
  const [query, setQuery] = useState('');
  const [folderId, setFolderId] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const scrollPad = useScrollPad(110);
  const refreshGap = useAnimatedValue(refreshing ? REFRESH_GAP : 0);

  // «+» на нижней панели (VaultTabs) создаёт запись в папке, выбранной здесь.
  useEffect(() => {
    useUiStore.getState().setListFolder(folderId);
    return () => useUiStore.getState().setListFolder('');
  }, [folderId]);
  useEffect(() => { void useFavorites.getState().load(); }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(
    () => (vault ? buildHomeView(vault, folderId, query, { ids: favoriteIds, only: favoritesOnly }) : null),
    [vault, folderId, query, favoritesOnly, favoriteIds, rev],
  );
  // Путь папки показываем только в поиске; расположение папок считаем один раз на все строки.
  const folders = useMemo(() => (vault && view?.searching ? vault.resolve() : null), [vault, view]);
  const actions = useMemo(() => rowActions(showToast), [showToast]);
  const count = view?.entries.length ?? 0;
  const renderItem = useCallback(({ item, index }: { item: VaultEntry; index: number }) => (
    <EntryRow entry={item} first={index === 0} last={index === count - 1}
      path={vault && folders ? pathLabel(vault, item.folderId, folders) : null} actions={actions} />
  ), [vault, folders, count, actions]);
  if (!vault || !view) return <Screen><Body muted>Хранилище заблокировано.</Body></Screen>;

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncController.refresh();
      const { indicator } = useSyncStatus.getState();
      if (indicator === 'notConfigured' || indicator === 'signedOut') showToast(syncDetailText[indicator]!);
    } finally { setRefreshing(false); }
  };

  const submitPrompt = async (name: string) => {
    if (!prompt) return;
    const { renameFolder, addFolder } = useVaultStore.getState();
    const r = prompt.kind === 'rename' ? await renameFolder(prompt.id, name) : await addFolder(name, prompt.parentId);
    if (r.ok) { setPrompt(null); setPromptError(null); } else setPromptError(r.message);
  };

  const chipMenu = (c: FolderChip) => actionMenu(c.name, [
    { text: 'Новая подпапка', onPress: () => { setPromptError(null); setPrompt({ kind: 'new', parentId: c.id }); } },
    { text: 'Переименовать', onPress: () => { setPromptError(null); setPrompt({ kind: 'rename', id: c.id, name: c.name }); } },
    { text: 'Удалить', destructive: true, onPress: () => {
      const parent = vault.pathOf(c.id).slice(-2, -1)[0]?.name ?? 'корень';
      confirmDialog(`Удалить папку «${c.name}»?`, `Записи и подпапки не удалятся — они переедут в «${parent}».`, 'Удалить', async () => {
        const r = await useVaultStore.getState().deleteFolder(c.id);
        if (r.ok) { if (view.selectedPath.includes(c.id)) setFolderId(''); } else showToast(r.message);
      });
    } },
  ]);

  const addEntry = () => useUiStore.getState().openEditor(view.folderId ? { folder: view.folderId } : {});

  const header = (
    <Animated.View style={{ gap: 14, paddingTop: refreshGap }}>
      {!view.searching ? (
        <View style={[s.hero, { backgroundColor: t.hero, backgroundImage: t.heroImage }]}>
          <View style={s.heroTop}>
            <Txt size={14} weight="medium" style={{ color: t.heroMute }}>Моё хранилище</Txt>
            <SyncStatusBadge />
          </View>
          {view.total === 0 ? (
            // Пустое хранилище по макету 21: подсказка и одно действие; импорта CSV в мобильном приложении нет.
            <>
              <Txt weight="bold" size={30} style={{ color: t.onHero, letterSpacing: -0.8, lineHeight: 34 }}>Сундук пока пуст</Txt>
              <Txt size={15} style={{ color: t.heroMute, lineHeight: 21, marginBottom: 8 }}>Добавьте первую запись: пароль можно сгенерировать прямо в ней.</Txt>
              <Button title="Запись" icon="plus" accent onPress={addEntry} />
            </>
          ) : (
            <Txt weight="bold" size={46} style={{ color: t.onHero, letterSpacing: -1.5, lineHeight: 52 }}>
              {String(view.total)}
              <Txt size={18} weight="semibold" style={{ color: t.heroMute, letterSpacing: 0 }}> {recordsWord(view.total)}</Txt>
            </Txt>
          )}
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

      {count > 0 ? (
        <View style={s.sectionHead}>
          <Txt weight="bold" size={16}>{view.searching ? 'Найдено' : 'Все по алфавиту'}</Txt>
          <Txt weight="semibold" size={13} tone="muted">{String(count)}</Txt>
        </View>
      ) : null}
    </Animated.View>
  );

  return (
    <Screen bleed>
      <View style={s.topRow}>
        <View style={[s.search, { backgroundColor: t.panel }]}>
          <Icon name="search" color={t.muted} size={17} strokeWidth={2.2} />
          <TextField
            accessibilityLabel="Поиск" placeholder="Поиск в хранилище" placeholderTextColor={t.muted}
            selectionColor={t.accentText} value={query} onChangeText={setQuery} returnKeyType="search"
            autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
        </View>
        <IconButton icon="lock" label="Заблокировать"
          onPress={() => { useVaultStore.getState().lock(); router.replace('/'); }} />
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={view.entries}
        keyExtractor={(e) => e.id}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          // −16: кружок Android встаёт по центру раздвинутого места (REFRESH_GAP).
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} progressViewOffset={-16}
            colors={[t.accentText]} progressBackgroundColor={t.panel} tintColor={t.accentText} />
        }
        contentContainerStyle={{ paddingBottom: scrollPad }}
        ListEmptyComponent={view.total === 0 && !view.searching ? undefined : <Body muted>{view.searching || favoritesOnly || folderId !== '' ? 'Ничего не найдено.' : 'Записей пока нет.'}</Body>}
        renderItem={renderItem}
      />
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

interface RowActions { open(e: VaultEntry): void; copyPassword(e: VaultEntry): void; copyLogin(e: VaultEntry): void; menu(e: VaultEntry): void }

/** Действия строки списка: один объект на экран, поэтому строки (memo) не перерисовываются от тоста, поиска и обновления. */
function rowActions(showToast: (text: string) => void): RowActions {
  const copy = (text: string, done: string, empty: string) => {
    if (!text) { showToast(empty); return; }
    void secretClipboard.copy(text);
    showToast(done);
  };
  return {
    open: (e) => useUiStore.getState().openEntry(e.id),
    copyPassword: (e) => copy(e.password, COPIED_TEXT, 'У записи нет пароля'),
    copyLogin: (e) => copy(e.username, LOGIN_COPIED_TEXT, 'У записи нет логина'),
    menu: (e) => actionMenu(e.title, [
      { text: 'Изменить', onPress: () => useUiStore.getState().openEditor({ id: e.id }) },
      { text: useFavorites.getState().ids.includes(e.id) ? 'Убрать из избранного' : 'В избранное',
        onPress: () => { void useFavorites.getState().toggle(e.id); } },
      { text: 'Переместить', onPress: () => {
        useUiStore.getState().requestFolderPick({
          selected: e.folderId,
          onPick: async (target) => {
            const r = await useVaultStore.getState().moveEntry(e.id, target);
            if (!r.ok) showToast(r.message);
          },
        });
      } },
      { text: 'Удалить', destructive: true, onPress: () => confirmDialog(
        `Удалить «${e.title}»?`, 'Это действие синхронизируется на все устройства.', 'Удалить',
        async () => { const r = await useVaultStore.getState().deleteEntry(e.id); if (!r.ok) showToast(r.message); }) },
    ]),
  };
}

const EntryRow = React.memo(function EntryRow({ entry, first, last, path, actions }:
  { entry: VaultEntry; first: boolean; last: boolean; path: string | null; actions: RowActions }) {
  const t = useTheme();
  return (
    <SwipeRow label="Логин" onSwipe={() => actions.copyLogin(entry)}>
      <View style={[s.entry, { backgroundColor: t.panel, borderTopColor: t.line, borderTopWidth: first ? 0 : 1 },
        first && s.entryFirst, last && s.entryLast]}>
        <Tap
          accessibilityRole="button" accessibilityLabel={entry.title}
          onPress={() => actions.open(entry)} onLongPress={() => actions.menu(entry)} style={s.entryMain}>
          <Avatar title={entry.title} icon={entry.icon} size={44} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="semibold" size={16} numberOfLines={1}>{entry.title}</Txt>
            {path !== null ? <Txt size={13} tone="muted" numberOfLines={1}>{path}</Txt> : null}
            {entry.username ? <Txt size={13} tone="muted" numberOfLines={1}>{entry.username}</Txt> : null}
          </View>
        </Tap>
        <IconButton icon="copy" confirm={entry.password !== ''} label={`Копировать пароль: ${entry.title}`} onPress={() => actions.copyPassword(entry)} />
      </View>
    </SwipeRow>
  );
});

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 16, borderRadius: radius.pill },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  hero: { borderRadius: radius.button, paddingHorizontal: 20, paddingVertical: 18, gap: 6 },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', gap: 8 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 6, paddingBottom: 10 },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 14, paddingRight: 8 },
  entryFirst: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  entryLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  entryMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingRight: 8 },
});
