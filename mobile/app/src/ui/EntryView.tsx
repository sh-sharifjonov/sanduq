import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useFavorites } from '../store/favoritesStore';
import { secretClipboard, CLIPBOARD_CLEAR_MS } from '../services/clipboard';
import { pathLabelOfEntry } from '../services/vaultView';
import { modifiedLabel, webUrl } from '../services/entryDetail';
import { Avatar, Body, Button, Card, Screen, StrengthMeter, Txt } from './components';
import { Chip, IconButton, Toast, useToast } from './widgets';
import { COPIED_TEXT } from '../services/clipboard';
import { monoFamily, useTheme } from './theme';

export const HIDDEN_PASSWORD = '••••••••••••';
export const isWebUrl = (u: string) => webUrl(u) !== null;
const copiedText = (what: string) => `${what} скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/** Карточка записи: открывается маршрутом-листом (formSheet) поверх списка, закрывается свайпом вниз. */
export function EntryView({ id }: { id: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const favoriteIds = useFavorites((s) => s.ids);
  const [shown, setShown] = useState(false);
  const [toast, showToast] = useToast();
  const entry = vault?.find(id);
  useEffect(() => { if (vault && !entry) router.back(); }, [vault, entry]);   // запись удалена (в т.ч. из редактора)
  if (!vault || !entry) return <Screen><Body muted>Запись не найдена.</Body></Screen>;
  const isFavorite = favoriteIds.includes(entry.id);

  const copy = (text: string, msg: string) => { void secretClipboard.copy(text); showToast(msg); };
  const site = webUrl(entry.url);
  const openSite = () => { if (site) void Linking.openURL(site); };

  const field = (label: string, value: string, onCopy: (() => void) | null, extra?: React.ReactNode) => (value ? (
    <Card style={s.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Копировать поле «${label}»`}
        disabled={!onCopy} onPress={onCopy ?? undefined} style={{ flex: 1, paddingVertical: 2 }}>
        <Txt size={12} tone="muted">{label}</Txt>
        <Txt size={16}>{value}</Txt>
      </Pressable>
      {extra}
    </Card>
  ) : null);

  return (
    <Screen>
      <View style={s.header}>
        <Avatar title={entry.title} size={52} />
        <View style={{ flex: 1 }}>
          <Txt accessibilityRole="header" weight="bold" size={20} numberOfLines={2}>{entry.title}</Txt>
          <Txt size={13} tone="muted">{pathLabelOfEntry(vault, entry)}</Txt>
        </View>
        <Button compact secondary title="Изменить"
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: { id: entry.id } })} />
        <IconButton icon="star" soft={isFavorite}
          label={isFavorite ? 'Убрать из избранного' : 'В избранное'}
          onPress={() => { void useFavorites.getState().toggle(entry.id); }} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 40 }}>
        <Button title="Копировать пароль" icon="key" disabled={!entry.password}
          onPress={() => copy(entry.password, COPIED_TEXT)} />
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Button title="Копировать логин" secondary icon="copy" disabled={!entry.username}
              onPress={() => copy(entry.username, copiedText('Логин'))} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Открыть сайт" secondary icon="external" disabled={!site} onPress={openSite} />
          </View>
        </View>
        {field('Логин', entry.username, () => copy(entry.username, copiedText('Логин')))}
        <Card style={s.card}>
          <Pressable accessibilityRole="button" accessibilityLabel="Копировать поле «Пароль»"
            disabled={!entry.password} onPress={() => copy(entry.password, COPIED_TEXT)} style={{ flex: 1, paddingVertical: 2 }}>
            <Txt size={12} tone="muted">Пароль</Txt>
            <Text testID="password-value" style={[s.password, { color: t.text }]}>
              {entry.password ? (shown ? entry.password : HIDDEN_PASSWORD) : '—'}
            </Text>
          </Pressable>
          {entry.password ? (
            <IconButton icon={shown ? 'eyeOff' : 'eye'} soft={false} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
          ) : null}
        </Card>
        {entry.password ? <StrengthMeter password={entry.password} /> : null}
        {field('Сайт', entry.url, () => copy(entry.url.trim(), copiedText('Сайт')))}
        {entry.tags.length > 0 ? (
          <View style={s.tags}>{entry.tags.map((x) => <Chip key={x} label={`#${x}`} />)}</View>
        ) : null}
        {field('Заметки', entry.notes, () => copy(entry.notes, copiedText('Заметки')))}
        {entry.updatedAt > 0 ? <Txt size={12} tone="muted">{modifiedLabel(entry.updatedAt)}</Txt> : null}
      </ScrollView>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, paddingLeft: 16, paddingRight: 6 },
  password: { fontFamily: monoFamily, fontSize: 17, letterSpacing: 0.5 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
