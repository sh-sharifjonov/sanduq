import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useVaultStore } from '../store/vaultStore';
import { useFavorites } from '../store/favoritesStore';
import { useUiStore } from '../store/uiStore';
import { toggleBackupCode } from '../../../../packages/core/src/backupCodes';
import { secretClipboard, CLIPBOARD_CLEAR_MS, COPIED_TEXT } from '../services/clipboard';
import { modifiedLabel, passwordSummary, webUrl } from '../services/entryDetail';
import { TOTP_INVALID_TEXT, totpView } from '../services/totpView';
import { Tap, Avatar, Body, Button, Group, Txt } from './components';
import { IconButton, Toast, confirmDialog, useToast } from './widgets';
import { Icon } from './Icon';
import { monoFamily, radius, useTheme } from './theme';

export const HIDDEN_PASSWORD = '••••••••••••';
const copiedText = (what: string) => `${what} скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`;

/**
 * Карточка записи по дизайну 3.0 (экран 02) — содержимое листа (VaultLayers): плитка и заголовок по центру, одна группа полей
 * с круглыми кнопками копирования, сводка «Изменено · надёжный пароль», внизу «Удалить» и «Изменить».
 */
export function EntryView({ id }: { id: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const favoriteIds = useFavorites((s) => s.ids);
  const [shown, setShown] = useState(false);
  const [codesShown, setCodesShown] = useState(false);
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
  useEffect(() => { if (vault && !entry) useUiStore.getState().closeEntry(); }, [vault, entry]);   // запись удалена (в т.ч. из редактора)
  if (!vault || !entry) return <Body muted>Запись не найдена.</Body>;
  const isFavorite = favoriteIds.includes(entry.id);

  const copy = (text: string, msg: string) => { void secretClipboard.copy(text); showToast(msg); };
  const site = webUrl(entry.url);
  const remove = () => confirmDialog(`Удалить «${entry.title}»?`, 'Это действие синхронизируется на все устройства.', 'Удалить', async () => {
    const r = await useVaultStore.getState().deleteEntry(entry.id);
    if (!r.ok) showToast(r.message);
  });

  /** Строка группы: подпись 12 muted + значение; касание копирует, справа — действия. */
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
  const toggleCode = async (code: string) => {
    const r = await useVaultStore.getState().updateEntry({ ...entry, backupCodes: toggleBackupCode(entry.backupCodes, code) });
    if (!r.ok) showToast(r.message);
  };
  const tv = totpView(entry.totp, now);
  const summary = [entry.updatedAt > 0 ? modifiedLabel(entry.updatedAt) : '', passwordSummary(entry.password)].filter(Boolean).join(' · ');

  return (
    <View style={{ gap: 14 }}>
      <View style={s.hero}>
        <Avatar title={entry.title} icon={entry.icon} size={68} />
        <Txt accessibilityRole="header" weight="bold" size={22} numberOfLines={2} style={s.heroTitle}>{entry.title}</Txt>
        <Tap accessibilityRole="button" accessibilityState={{ selected: isFavorite }}
          accessibilityLabel={isFavorite ? 'Убрать из избранного' : 'В избранное'}
          onPress={() => { void useFavorites.getState().toggle(entry.id); }}
          style={[s.fav, { backgroundColor: isFavorite ? t.accentSoft : t.sunken }]}>
          <Icon name="star" color={isFavorite ? t.accentText : t.muted} size={14} strokeWidth={2.4} />
          <Txt size={13} weight="semibold" tone={isFavorite ? 'accent' : 'muted'}>{isFavorite ? 'В избранном' : 'В избранное'}</Txt>
        </Tap>
      </View>
      <Group>
        {row('Логин', <Txt size={15} weight="semibold">{entry.username || '—'}</Txt>,
          entry.username ? () => copy(entry.username, copiedText('Логин')) : null,
          <IconButton icon="copy" label="Копировать логин" disabled={!entry.username}
            onPress={() => copy(entry.username, copiedText('Логин'))} />)}
        {row('Пароль',
          <Text testID="password-value" style={[s.password, { color: t.text }]}>
            {entry.password ? (shown ? entry.password : HIDDEN_PASSWORD) : '—'}
          </Text>,
          entry.password ? () => copy(entry.password, COPIED_TEXT) : null,
          entry.password ? (
            <View style={s.actions}>
              <IconButton icon={shown ? 'eyeOff' : 'eye'} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
              <IconButton icon="copy" accent label="Копировать пароль" onPress={() => copy(entry.password, COPIED_TEXT)} />
            </View>
          ) : null)}
        {tv.state === 'invalid' ? row('Одноразовый код (TOTP)', <Txt size={15} tone="danger">{TOTP_INVALID_TEXT}</Txt>, null, null) : null}
        {tv.state === 'ok' ? row('Одноразовый код (TOTP)',
          <Text testID="totp-value" style={[s.password, { color: t.text, fontSize: 20 }]}>{tv.grouped}</Text>,
          () => copy(tv.code, copiedText('Код')),
          <View style={s.actions}>
            <Txt testID="totp-left" size={13} weight="semibold" tone={tv.secondsRemaining <= 5 ? 'danger' : 'muted'}>{tv.secondsRemaining} с</Txt>
            <IconButton icon="copy" label="Копировать код" onPress={() => copy(tv.code, copiedText('Код'))} />
          </View>) : null}
        {entry.backupCodes.length > 0 ? (
          <View>
            <View style={s.row}>
              <View style={s.rowMain}>
                <Txt size={12} tone="muted">Коды восстановления</Txt>
                <Txt testID="backup-left" size={15} weight="semibold">
                  {`Осталось ${entry.backupCodes.filter((c) => !c.used).length} из ${entry.backupCodes.length}`}
                </Txt>
              </View>
              <IconButton icon={codesShown ? 'eyeOff' : 'eye'} label={codesShown ? 'Скрыть коды восстановления' : 'Показать коды восстановления'}
                onPress={() => setCodesShown((v) => !v)} />
            </View>
            {codesShown ? entry.backupCodes.map((c, i) => (
              <View key={c.code} style={s.codeRow}>
                <Tap accessibilityRole="button" accessibilityLabel={`Копировать код восстановления ${i + 1}${c.used ? ' (использован)' : ''}`}
                  onPress={() => copy(c.code, copiedText('Код'))} style={s.codeMain}>
                  <Text style={[s.password, { color: c.used ? t.muted : t.text }, c.used && { textDecorationLine: 'line-through' }]}>{c.code}</Text>
                </Tap>
                <IconButton icon="check" accent={c.used} label={c.used ? `Код ${i + 1}: снять отметку «использован»` : `Код ${i + 1}: отметить использованным`}
                  onPress={() => void toggleCode(c.code)} />
              </View>
            )) : null}
          </View>
        ) : null}
        {entry.url ? row('Сайт', <Txt size={15} weight="semibold" numberOfLines={1}>{entry.url}</Txt>,
          () => copy(entry.url.trim(), copiedText('Сайт')),
          <IconButton icon="arrow" label="Открыть сайт" disabled={!site} onPress={() => { if (site) void Linking.openURL(site); }} />) : null}
        {entry.notes ? row('Заметки', <Txt size={15} weight="semibold" style={{ lineHeight: 20 }}>{entry.notes}</Txt>,
          () => copy(entry.notes, copiedText('Заметки')), null) : null}
      </Group>
      {summary ? <Txt size={12} tone="muted" style={s.pad}>{summary}</Txt> : null}
      <View style={s.buttons}>
        <View style={{ flex: 1 }}><Button title="Удалить" icon="trash" danger="soft" onPress={remove} /></View>
        <View style={{ flex: 1 }}><Button title="Изменить" icon="edit" accent onPress={() => useUiStore.getState().openEditor({ id: entry.id })} /></View>
      </View>
      <Toast text={toast} />
    </View>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', gap: 10 },
  heroTitle: { textAlign: 'center', letterSpacing: -0.4 },
  fav: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: radius.pill },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingLeft: 16, paddingRight: 8 },
  rowMain: { flex: 1, minWidth: 0, gap: 3, paddingVertical: 8 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingLeft: 16, paddingRight: 8 },
  codeMain: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  password: { fontFamily: monoFamily, fontSize: 15, letterSpacing: 1.5 },
  pad: { paddingHorizontal: 6 },
  buttons: { flexDirection: 'row', gap: 10 },
});
