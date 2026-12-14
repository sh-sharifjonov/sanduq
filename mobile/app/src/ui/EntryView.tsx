import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useFavorites } from '../store/favoritesStore';
import { secretClipboard, CLIPBOARD_CLEAR_MS } from '../services/clipboard';
import { pathLabelOfEntry } from '../services/vaultView';
import { modifiedLabel, webUrl } from '../services/entryDetail';
import { TOTP_INVALID_TEXT, totpView } from '../services/totpView';
import { Avatar, Body, Button, Card, Screen, StrengthMeter, Txt } from './components';
import { IconButton, Toast, useToast } from './widgets';
import { COPIED_TEXT } from '../services/clipboard';
import { Icon } from './Icon';
import { monoFamily, useTheme } from './theme';

export const HIDDEN_PASSWORD = '••••••••••••';
export const isWebUrl = (u: string) => webUrl(u) !== null;
const copiedText = (what: string) => `${what} скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/** Карточка записи (Sanduq 2.0): шапка, сгруппированные поля Логин/Пароль/Сайт, заметки, внизу — «Копировать пароль». Маршрут-лист (formSheet), закрывается свайпом вниз. */
export function EntryView({ id }: { id: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const favoriteIds = useFavorites((s) => s.ids);
  const [shown, setShown] = useState(false);
  const [toast, showToast] = useToast();
  const entry = vault?.find(id);
  const hasTotp = !!entry?.totp;
  const [now, setNow] = useState(Date.now);
  // Код меняется раз в период: тикаем раз в секунду, только пока на карточке есть TOTP (и она открыта).
  useEffect(() => {
    if (!hasTotp) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasTotp]);
  useEffect(() => { if (vault && !entry) router.back(); }, [vault, entry]);   // запись удалена (в т.ч. из редактора)
  if (!vault || !entry) return <Screen><Body muted>Запись не найдена.</Body></Screen>;
  const isFavorite = favoriteIds.includes(entry.id);

  const copy = (text: string, msg: string) => { void secretClipboard.copy(text); showToast(msg); };
  const site = webUrl(entry.url);
  const openSite = () => { if (site) void Linking.openURL(site); };

  /** Строка группы: подпись 12 muted + значение; касание копирует, справа — действие. */
  const row = (label: string, value: React.ReactNode, onCopy: (() => void) | null, trailing: React.ReactNode, first = false) => (
    <View style={[s.row, first ? null : { borderTopWidth: 1, borderTopColor: t.line }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Копировать поле «${label}»`}
        disabled={!onCopy} onPress={onCopy ?? undefined} style={s.rowMain}>
        <Txt size={12} tone="muted">{label}</Txt>
        {value}
      </Pressable>
      {trailing}
    </View>
  );

  return (
    <Screen>
      <View style={s.header}>
        <Avatar title={entry.title} size={54} />
        <View style={{ flex: 1 }}>
          <Txt accessibilityRole="header" weight="bold" size={21} numberOfLines={2}>{entry.title}</Txt>
          <Txt size={13} tone="muted">{pathLabelOfEntry(vault, entry)}</Txt>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Изменить" hitSlop={8}
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: { id: entry.id } })}>
          <Txt size={16} weight="medium" tone="accent">Изменить</Txt>
        </Pressable>
        <IconButton icon="star" soft={isFavorite}
          label={isFavorite ? 'Убрать из избранного' : 'В избранное'}
          onPress={() => { void useFavorites.getState().toggle(entry.id); }} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Card>
          {row('Логин', <Txt size={15}>{entry.username || '—'}</Txt>, entry.username ? () => copy(entry.username, copiedText('Логин')) : null,
            <Pressable accessibilityRole="button" accessibilityLabel="Копировать логин" accessibilityState={{ disabled: !entry.username }}
              disabled={!entry.username} onPress={() => copy(entry.username, copiedText('Логин'))}
              style={[s.pill, { backgroundColor: t.accentSoft, opacity: entry.username ? 1 : 0.5 }]}>
              <Txt size={14} weight="semibold" tone="accent">Копировать</Txt>
            </Pressable>, true)}
          {row('Пароль',
            <Text testID="password-value" style={[s.password, { color: t.text }]}>
              {entry.password ? (shown ? entry.password : HIDDEN_PASSWORD) : '—'}
            </Text>,
            entry.password ? () => copy(entry.password, COPIED_TEXT) : null,
            entry.password ? (
              <IconButton icon={shown ? 'eyeOff' : 'eye'} soft={false} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
            ) : null)}
          {row('Сайт', <Txt size={15} tone={entry.url ? 'accent' : 'text'} numberOfLines={1}>{entry.url || '—'}</Txt>,
            entry.url ? () => copy(entry.url.trim(), copiedText('Сайт')) : null,
            <Pressable accessibilityRole="button" accessibilityLabel="Открыть сайт" accessibilityState={{ disabled: !site }}
              disabled={!site} hitSlop={4} onPress={openSite} style={[s.open, { opacity: site ? 1 : 0.4 }]}>
              <Icon name="external" color={t.muted} size={18} />
            </Pressable>)}
          {(() => {
            const tv = totpView(entry.totp, now);
            if (tv.state === 'none') return null;
            if (tv.state === 'invalid') return row('Одноразовый код (TOTP)', <Txt size={15} tone="danger">{TOTP_INVALID_TEXT}</Txt>, null, null);
            return row('Одноразовый код (TOTP)',
              <Text testID="totp-value" style={[s.password, { color: t.text, fontSize: 20 }]}>{tv.grouped}</Text>,
              () => copy(tv.code, copiedText('Код')),
              <Txt testID="totp-left" size={14} tone={tv.secondsRemaining <= 5 ? 'danger' : 'muted'} style={{ minWidth: 40, textAlign: 'right' }}>
                {tv.secondsRemaining} с
              </Txt>);
          })()}
        </Card>
        {entry.password ? <StrengthMeter password={entry.password} /> : null}
        {entry.notes ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Копировать поле «Заметки»" onPress={() => copy(entry.notes, copiedText('Заметки'))}>
            <Card style={s.notes}>
              <Txt size={12} tone="muted" style={{ marginBottom: 4 }}>Заметки</Txt>
              <Txt size={15} style={{ lineHeight: 22 }}>{entry.notes}</Txt>
            </Card>
          </Pressable>
        ) : null}
        {entry.updatedAt > 0 ? <Txt size={12} tone="muted">{modifiedLabel(entry.updatedAt)}</Txt> : null}
      </ScrollView>
      <Button title="Копировать пароль" disabled={!entry.password} onPress={() => copy(entry.password, COPIED_TEXT)} />
      <Txt size={12} tone="muted" style={{ textAlign: 'center' }}>Буфер очистится через {CLIPBOARD_CLEAR_MS / 1000} с</Txt>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, paddingLeft: 14, paddingRight: 8 },
  rowMain: { flex: 1, gap: 3, paddingVertical: 8 },
  pill: { height: 36, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  open: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  notes: { padding: 14 },
  password: { fontFamily: monoFamily, fontSize: 15, letterSpacing: 1.5 },
});
