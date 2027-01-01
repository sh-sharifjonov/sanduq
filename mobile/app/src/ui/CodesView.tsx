// Вкладка «Коды 2FA» (ADR 0016): записи, у которых есть TOTP, в том же виде, что и вкладка «Записи». Своих данных у раздела нет.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { codesWord, sortByTitle } from '../services/homeModel';
import { totpView } from '../services/totpView';
import { Body, Button, Screen, Txt, useScrollPad } from './components';
import { Toast, actionMenu, useToast } from './widgets';
import { RefreshList } from './RefreshList';
import { FAB_SCROLL_PAD } from './motion';
import { EntryRow, Hero, HeroCount, SearchRow, SectionHead, refreshVault, rowActions } from './listParts';
import { useTheme } from './theme';
import { CODES_EMPTY, CODES_EMPTY_TITLE, CODES_TITLE, ENTER_KEY, SCAN_GOOGLE, SCAN_SITE } from './otpText';

/** «+» на вкладке «Коды». */
export function addCodeMenu() {
  const { setOtpAdd, openEditor } = useUiStore.getState();
  actionMenu('Добавить код', [
    { text: SCAN_SITE, onPress: () => setOtpAdd('site') },
    { text: SCAN_GOOGLE, onPress: () => setOtpAdd('google') },
    { text: ENTER_KEY, onPress: () => openEditor({}) },
  ]);
}

export function CodesView() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  const rev = useVaultStore((s) => s.rev);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now);
  const [toast, showToast] = useToast();
  const scrollPad = useScrollPad(FAB_SCROLL_PAD);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => sortByTitle((vault?.entriesList ?? []).filter((e) => e.totp !== '')), [vault, rev]);
  const searching = query.trim() !== '';
  // Поиск хранилища смотрит и в заметки; ключ TOTP он не ищет.
  const shown = useMemo(() => {
    if (!vault || !searching) return all;
    const found = new Set(vault.search(query).map((e) => e.id));
    return all.filter((e) => found.has(e.id));
  }, [all, vault, query, searching]);
  const actions = useMemo(() => rowActions(showToast), [showToast]);
  const count = shown.length;
  const renderItem = useCallback(({ item, index }: { item: VaultEntry; index: number }) => (
    <EntryRow entry={item} first={index === 0} last={index === count - 1} path={null} actions={actions} code={totpView(item.totp, now)} />
  ), [count, actions, now]);
  if (!vault) return <Screen><Body muted>Хранилище заблокировано.</Body></Screen>;

  const header = (
    <View style={{ gap: 14 }}>
      {!searching ? (
        <Hero title={CODES_TITLE}>
          {all.length === 0 ? (
            <>
              <Txt weight="bold" size={30} style={{ color: t.onHero, letterSpacing: -0.8, lineHeight: 34 }}>{CODES_EMPTY_TITLE}</Txt>
              <Txt size={15} style={{ color: t.heroMute, lineHeight: 21, marginBottom: 8 }}>{CODES_EMPTY}</Txt>
              <Button title="Добавить код" icon="plus" accent onPress={addCodeMenu} />
            </>
          ) : <HeroCount n={all.length} word={codesWord(all.length)} />}
        </Hero>
      ) : null}
      {count > 0 ? <SectionHead title={searching ? 'Найдено' : 'Все по алфавиту'} n={count} /> : null}
    </View>
  );

  return (
    <Screen bleed>
      <SearchRow value={query} onChange={setQuery} placeholder="Поиск кода" />
      <RefreshList
        header={header}
        onRefresh={() => refreshVault(showToast)}
        data={shown}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ paddingBottom: scrollPad }}
        ListEmptyComponent={searching ? <Body muted>Ничего не найдено.</Body> : undefined}
        renderItem={renderItem}
      />
      <Toast text={toast} />
    </Screen>
  );
}
