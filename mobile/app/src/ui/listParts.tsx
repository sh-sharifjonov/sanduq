// Общие части вкладок «Записи» и «Коды»: строка поиска с замком, карточка с числом, строка списка и её действия.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { useFavorites } from '../store/favoritesStore';
import { CLIPBOARD_CLEAR_MS, COPIED_TEXT, secretClipboard } from '../services/clipboard';
import { TOTP_INVALID_TEXT, totpView, type TotpView } from '../services/totpView';
import { Avatar, Tap, Txt } from './components';
import { Icon } from './Icon';
import { IconButton, actionMenu } from './widgets';
import { SwipeRow } from './SwipeRow';
import { confirmDelete } from './Trash';
import { fontFamily, monoFamily, radius, useTheme } from './theme';
import { syncController, useSyncStatus } from '../sync/runtime';
import { SyncStatusBadge } from './SyncStatus';
import { syncDetailText } from './syncText';
import { TextField } from './TextField';

export const LOGIN_COPIED_TEXT = 'Логин скопирован';
export const CODE_COPIED_TEXT = `Код скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/** Закреплена над списком: в прокрутке поле ловило бы касания и открывало клавиатуру. */
export function SearchRow({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const t = useTheme();
  return (
    <View style={s.topRow}>
      <View style={[s.search, { backgroundColor: t.panel }]}>
        <Icon name="search" color={t.muted} size={17} strokeWidth={2.2} />
        <TextField
          accessibilityLabel="Поиск" placeholder={placeholder} placeholderTextColor={t.muted}
          selectionColor={t.accentText} value={value} onChangeText={onChange} returnKeyType="search"
          autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
          style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
      </View>
      <IconButton icon="lock" label="Заблокировать"
        onPress={() => { useVaultStore.getState().lock(); router.replace('/'); }} />
    </View>
  );
}

export function Hero({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[s.hero, { backgroundColor: t.hero, backgroundImage: t.heroImage }]}>
      <View style={s.heroTop}>
        <Txt size={14} weight="medium" style={{ color: t.heroMute }}>{title}</Txt>
        <SyncStatusBadge />
      </View>
      {children}
    </View>
  );
}

export function HeroCount({ n, word }: { n: number; word: string }) {
  const t = useTheme();
  return (
    <Txt weight="bold" size={46} style={{ color: t.onHero, letterSpacing: -1.5, lineHeight: 52 }}>
      {String(n)}
      <Txt size={18} weight="semibold" style={{ color: t.heroMute, letterSpacing: 0 }}> {word}</Txt>
    </Txt>
  );
}

export const SectionHead = ({ title, n }: { title: string; n: number }) => (
  <View style={s.sectionHead}>
    <Txt weight="bold" size={16}>{title}</Txt>
    <Txt weight="semibold" size={13} tone="muted">{String(n)}</Txt>
  </View>
);

/** Потянули список вниз. */
export async function refreshVault(showToast: (text: string) => void): Promise<void> {
  await syncController.refresh();
  const { indicator } = useSyncStatus.getState();
  if (indicator === 'notConfigured' || indicator === 'signedOut') showToast(syncDetailText[indicator]!);
}

function CodeLine({ id, code }: { id: string; code: TotpView }) {
  const t = useTheme();
  if (code.state !== 'ok') return <Txt size={14} tone="danger">{TOTP_INVALID_TEXT}</Txt>;
  return (
    <View style={s.codeLine}>
      <Text testID={`code-${id}`} style={[s.code, { color: t.text }]}>{code.grouped}</Text>
      <Txt size={13} weight="semibold" tone={code.secondsRemaining <= 5 ? 'danger' : 'muted'}>{code.secondsRemaining} с</Txt>
    </View>
  );
}

export interface RowActions { open(e: VaultEntry): void; copyPassword(e: VaultEntry): void; copyLogin(e: VaultEntry): void; copyCode(e: VaultEntry): void; menu(e: VaultEntry): void }

/** Действия строки списка: один объект на экран, поэтому строки (memo) не перерисовываются от тоста, поиска и обновления. */
export function rowActions(showToast: (text: string) => void): RowActions {
  const copy = (text: string, done: string, empty: string) => {
    if (!text) { showToast(empty); return; }
    void secretClipboard.copy(text);
    showToast(done);
  };
  return {
    open: (e) => useUiStore.getState().openEntry(e.id),
    copyPassword: (e) => copy(e.password, COPIED_TEXT, 'У записи нет пароля'),
    copyLogin: (e) => copy(e.username, LOGIN_COPIED_TEXT, 'У записи нет логина'),
    copyCode: (e) => {
      const now = totpView(e.totp, Date.now());   // код на момент нажатия, а не последней отрисовки
      copy(now.state === 'ok' ? now.code : '', CODE_COPIED_TEXT, TOTP_INVALID_TEXT);
    },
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
      { text: 'Удалить', destructive: true, onPress: () => confirmDelete(e, (r) => { if (!r.ok) showToast(r.message); }) },
    ]),
  };
}

/** `code` — строка вкладки «Коды»: под логином живой код, кнопка справа копирует его, а не пароль. */
export const EntryRow = React.memo(function EntryRow({ entry, first, last, path, actions, code }:
  { entry: VaultEntry; first: boolean; last: boolean; path: string | null; actions: RowActions; code?: TotpView }) {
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
            {code ? <CodeLine id={entry.id} code={code} /> : null}
          </View>
        </Tap>
        {code
          ? <IconButton icon="copy" confirm={code.state === 'ok'} label={`Копировать код: ${entry.title}`} onPress={() => actions.copyCode(entry)} />
          : <IconButton icon="copy" confirm={entry.password !== ''} label={`Копировать пароль: ${entry.title}`} onPress={() => actions.copyPassword(entry)} />}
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
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 6, paddingBottom: 10 },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 14, paddingRight: 8 },
  entryFirst: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  entryLast: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  entryMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingRight: 8 },
  codeLine: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 },
  code: { fontFamily: monoFamily, fontSize: 22, letterSpacing: 1 },
});
