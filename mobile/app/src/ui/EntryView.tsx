import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { secretClipboard } from '../services/clipboard';
import { pathLabelOfEntry } from '../services/vaultView';
import { Avatar, Body, Button, Card, Screen, Txt } from './components';
import { Chip, IconButton, Toast, useToast } from './widgets';
import { COPIED_TEXT } from './GeneratorPanel';
import { monoFamily, useTheme } from './theme';

export const HIDDEN_PASSWORD = '••••••••••••';
export const isWebUrl = (u: string) => /^https?:\/\//i.test(u.trim());

export function EntryView({ id }: { id: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const [shown, setShown] = useState(false);
  const [toast, showToast] = useToast();
  const entry = vault?.find(id);
  useEffect(() => { if (vault && !entry) router.back(); }, [vault, entry]);   // запись удалена (в т.ч. из редактора)
  if (!vault || !entry) return <Screen><Body muted>Запись не найдена.</Body></Screen>;

  const copy = (text: string, msg: string) => { void secretClipboard.copy(text); showToast(msg); };

  const field = (label: string, value: string, extra?: React.ReactNode) => (value ? (
    <Card style={s.card}>
      <View style={{ flex: 1 }}>
        <Txt size={12} tone="muted">{label}</Txt>
        <Txt selectable size={16}>{value}</Txt>
      </View>
      {extra}
    </Card>
  ) : null);

  return (
    <Screen>
      <View style={s.header}>
        <IconButton icon="back" label="Назад" onPress={() => router.back()} />
        <Avatar title={entry.title} size={52} />
        <View style={{ flex: 1 }}>
          <Txt accessibilityRole="header" weight="bold" size={20} numberOfLines={2}>{entry.title}</Txt>
          <Txt size={13} tone="muted">{pathLabelOfEntry(vault, entry)}</Txt>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 100 }}>
        <Button title="Копировать пароль" icon="key" onPress={() => copy(entry.password, COPIED_TEXT)} />
        {field('Логин', entry.username,
          <IconButton icon="copy" soft={false} label="Копировать логин" onPress={() => copy(entry.username, 'Логин скопирован · очистится через 30 с')} />)}
        <Card style={s.card}>
          <View style={{ flex: 1 }}>
            <Txt size={12} tone="muted">Пароль</Txt>
            <Text testID="password-value" selectable={shown} style={[s.password, { color: t.text }]}>
              {shown ? entry.password : HIDDEN_PASSWORD}
            </Text>
          </View>
          <IconButton icon={shown ? 'eyeOff' : 'eye'} soft={false} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
        </Card>
        {field('Адрес', entry.url, isWebUrl(entry.url)
          ? <IconButton icon="external" soft={false} label="Открыть в браузере" onPress={() => void Linking.openURL(entry.url.trim())} /> : undefined)}
        {entry.tags.length > 0 ? (
          <View style={s.tags}>{entry.tags.map((x) => <Chip key={x} label={`#${x}`} />)}</View>
        ) : null}
        {field('Заметки', entry.notes)}
        <Button title="Изменить" secondary onPress={() => router.push({ pathname: '/vault/entry/edit', params: { id: entry.id } })} />
      </ScrollView>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, paddingLeft: 16, paddingRight: 6 },
  password: { fontFamily: monoFamily, fontSize: 17, letterSpacing: 0.5 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
