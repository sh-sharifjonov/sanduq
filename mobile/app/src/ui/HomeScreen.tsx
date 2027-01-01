import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { useFavorites } from '../store/favoritesStore';
import { buildHomeView, recordsWord, type FolderChip } from '../services/homeModel';
import { pathLabel } from '../services/vaultView';
import { Button, Body, Screen, Txt, useScrollPad } from './components';
import { Chip, PromptModal, Toast, actionMenu, confirmDialog, useToast } from './widgets';
import { RefreshList } from './RefreshList';
import { FAB_SCROLL_PAD } from './motion';
import { useTheme } from './theme';
import { EntryRow, Hero, HeroCount, SearchRow, SectionHead, refreshVault, rowActions } from './listParts';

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
  const scrollPad = useScrollPad(FAB_SCROLL_PAD);

  // «+» над нижней панелью (VaultTabs) создаёт запись в папке, выбранной здесь.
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

  const onRefresh = () => refreshVault(showToast);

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
    <View style={{ gap: 14 }}>
      {!view.searching ? (
        <Hero title="Моё хранилище">
          {view.total === 0 ? (
            // Пустое хранилище по макету 21: подсказка и одно действие; импорта CSV в мобильном приложении нет.
            <>
              <Txt weight="bold" size={30} style={{ color: t.onHero, letterSpacing: -0.8, lineHeight: 34 }}>Сундук пока пуст</Txt>
              <Txt size={15} style={{ color: t.heroMute, lineHeight: 21, marginBottom: 8 }}>Добавьте первую запись: пароль можно сгенерировать прямо в ней.</Txt>
              <Button title="Запись" icon="plus" accent onPress={addEntry} />
            </>
          ) : (
            <HeroCount n={view.total} word={recordsWord(view.total)} />
          )}
        </Hero>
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

      {count > 0 ? <SectionHead title={view.searching ? 'Найдено' : 'Все по алфавиту'} n={count} /> : null}
    </View>
  );

  return (
    <Screen bleed>
      <SearchRow value={query} onChange={setQuery} placeholder="Поиск в хранилище" />
      <RefreshList
        header={header}
        onRefresh={onRefresh}
        data={view.entries}
        keyExtractor={(e) => e.id}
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

const s = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8 },
});
