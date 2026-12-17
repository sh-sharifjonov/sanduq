import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useFavorites } from '../store/favoritesStore';
import { secretClipboard, CLIPBOARD_CLEAR_MS } from '../services/clipboard';
import { pathLabelOfEntry } from '../services/vaultView';
import { modifiedLabel, webUrl } from '../services/entryDetail';
import { TOTP_INVALID_TEXT, totpView } from '../services/totpView';
import { Tap, Avatar, Body, Button, Group, RoundButton, Screen, StrengthMeter, Txt } from './components';
import { IconButton, Toast, useToast } from './widgets';
import { COPIED_TEXT } from '../services/clipboard';
import { Icon } from './Icon';
import { monoFamily, radius, useTheme } from './theme';

export const HIDDEN_PASSWORD = '••••••••••••';
export const isWebUrl = (u: string) => webUrl(u) !== null;
const copiedText = (what: string) => `${what} скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/** Карточка записи по дизайну 3.0 (экран 02): путь и кнопки сверху, центрированная плитка и заголовок, одна группа полей, внизу — «Копировать пароль» и «Изменить». Маршрут-лист, закрывается свайпом вниз или «×». */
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
  const row = (label: string, value: React.ReactNode, onCopy: (() => void) | null, trailing: React.ReactNode) => (
    <View style={s.row}>
      <Tap accessibilityRole="button" accessibilityLabel={`Копировать поле «${label}»`}
        disabled={!onCopy} onPress={onCopy ?? undefined} style={s.rowMain}>
        <Txt size={12} tone="muted">{label}</Txt>
        {value}
      </Tap>
      {trailing}
    </View>
  );

  return (
    <Screen>
      <View style={s.topRow}>
        <Txt size={13} weight="bold" tone="muted" numberOfLines={1} style={s.path}>{pathLabelOfEntry(vault, entry)}</Txt>
        <IconButton icon="star" soft={isFavorite}
          label={isFavorite ? 'Убрать из избранного' : 'В избранное'}
          onPress={() => { void useFavorites.getState().toggle(entry.id); }} />
        <RoundButton icon="close" label="Закрыть" onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <View style={s.hero}>
          <Avatar title={entry.title} size={68} />
          <Txt accessibilityRole="header" weight="bold" size={22} numberOfLines={2} style={s.heroTitle}>{entry.title}</Txt>
        </View>
        <Group>
          {row('Логин', <Txt size={15}>{entry.username || '—'}</Txt>, entry.username ? () => copy(entry.username, copiedText('Логин')) : null,
            <Tap accessibilityRole="button" accessibilityLabel="Копировать логин" accessibilityState={{ disabled: !entry.username }}
              disabled={!entry.username} onPress={() => copy(entry.username, copiedText('Логин'))}
              style={[s.pill, { backgroundColor: t.accentSoft, opacity: entry.username ? 1 : 0.5 }]}>
              <Txt size={14} weight="semibold" tone="accent">Копировать</Txt>
            </Tap>)}
          {row('Пароль',
            <Text testID="password-value" style={[s.password, { color: t.text }]}>
              {entry.password ? (shown ? entry.password : HIDDEN_PASSWORD) : '—'}
            </Text>,
            entry.password ? () => copy(entry.password, COPIED_TEXT) : null,
            entry.password ? (
              <IconButton icon={shown ? 'eyeOff' : 'eye'} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
            ) : null)}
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
          {row('Сайт', <Txt size={15} tone={entry.url ? 'accent' : 'text'} numberOfLines={1}>{entry.url || '—'}</Txt>,
            entry.url ? () => copy(entry.url.trim(), copiedText('Сайт')) : null,
            <Tap accessibilityRole="button" accessibilityLabel="Открыть сайт" accessibilityState={{ disabled: !site }}
              disabled={!site} hitSlop={4} onPress={openSite}
              style={[s.open, { backgroundColor: t.sunken, opacity: site ? 1 : 0.4 }]}>
              <Icon name="external" color={t.text} size={16} />
            </Tap>)}
          {entry.notes ? row('Заметки', <Txt size={15} style={{ lineHeight: 20 }}>{entry.notes}</Txt>, () => copy(entry.notes, copiedText('Заметки')), null) : null}
        </Group>
        {entry.password ? <View style={s.pad}><StrengthMeter password={entry.password} /></View> : null}
        {entry.updatedAt > 0 ? <Txt size={12} tone="muted" style={s.pad}>{modifiedLabel(entry.updatedAt)}</Txt> : null}
      </ScrollView>
      <View style={s.actions}>
        <Button title="Копировать пароль" icon="copy" disabled={!entry.password} onPress={() => copy(entry.password, COPIED_TEXT)} />
        <Button title="Изменить" icon="edit" secondary
          onPress={() => router.push({ pathname: '/vault/entry/edit', params: { id: entry.id } })} />
      </View>
      <Txt size={12} tone="muted" style={{ textAlign: 'center' }}>Буфер очистится через {CLIPBOARD_CLEAR_MS / 1000} с</Txt>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  path: { flex: 1, minWidth: 0, textTransform: 'uppercase', letterSpacing: 0.6 },
  hero: { alignItems: 'center', gap: 12, paddingTop: 6 },
  heroTitle: { textAlign: 'center', letterSpacing: -0.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingLeft: 16, paddingRight: 8 },
  rowMain: { flex: 1, minWidth: 0, gap: 3, paddingVertical: 8 },
  pill: { height: 44, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  open: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  password: { fontFamily: monoFamily, fontSize: 15, letterSpacing: 1.5 },
  pad: { paddingHorizontal: 6 },
  actions: { gap: 10 },
});
