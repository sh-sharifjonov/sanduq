import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { secretClipboard } from '../services/clipboard';
import { pathLabelOfEntry } from '../services/vaultView';
import { Body, Button, Screen, Title } from './components';
import { Chip, IconButton, Toast, useToast } from './widgets';
import { COPIED_TEXT } from './GeneratorPanel';
import { useTheme } from './theme';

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
    <View style={[s.card, { backgroundColor: t.panel }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text>
        <Text selectable style={{ color: t.text, fontSize: 17 }}>{value}</Text>
      </View>
      {extra}
    </View>
  ) : null);

  return (
    <Screen>
      <View style={s.header}>
        <IconButton glyph="‹" label="Назад" onPress={() => router.back()} />
        <View style={{ flex: 1 }}><Title>{entry.title}</Title></View>
      </View>
      <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 100 }}>
        <Text style={{ color: t.muted }}>{pathLabelOfEntry(vault, entry)}</Text>
        {field('Логин', entry.username,
          <IconButton glyph="⧉" label="Копировать логин" onPress={() => copy(entry.username, 'Логин скопирован · очистится через 30 с')} />)}
        <View style={[s.card, { backgroundColor: t.panel }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.muted, fontSize: 13 }}>Пароль</Text>
            <Text testID="password-value" selectable={shown} style={{ color: t.text, fontSize: 17, fontFamily: 'monospace' }}>
              {shown ? entry.password : HIDDEN_PASSWORD}
            </Text>
          </View>
          <IconButton glyph={shown ? '🙈' : '👁'} label={shown ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShown((v) => !v)} />
          <IconButton glyph="⧉" label="Копировать пароль" onPress={() => copy(entry.password, COPIED_TEXT)} />
        </View>
        {field('Адрес', entry.url, isWebUrl(entry.url)
          ? <IconButton glyph="↗" label="Открыть в браузере" onPress={() => void Linking.openURL(entry.url.trim())} /> : undefined)}
        {entry.tags.length > 0 ? (
          <View style={s.tags}>{entry.tags.map((x) => <Chip key={x} label={`#${x}`} />)}</View>
        ) : null}
        {field('Заметки', entry.notes)}
        <Button title="Изменить" onPress={() => router.push({ pathname: '/vault/entry/edit', params: { id: entry.id } })} />
      </ScrollView>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, padding: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
