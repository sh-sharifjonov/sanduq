// Вкладка «Коды 2FA» (ADR 0016): записи, у которых есть TOTP. Своих данных у раздела нет.
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { CLIPBOARD_CLEAR_MS, secretClipboard } from '../services/clipboard';
import { sortByTitle } from '../services/homeModel';
import { TOTP_INVALID_TEXT, totpView } from '../services/totpView';
import { Avatar, Body, Button, Field, Group, Screen, ScreenHeader, Tap, Txt, useScrollPad } from './components';
import { IconButton, Toast, actionMenu, useToast } from './widgets';
import { monoFamily, useTheme } from './theme';
import { CODES_EMPTY, CODES_TITLE, ENTER_KEY, SCAN_GOOGLE, SCAN_SITE } from './otpText';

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
  const scrollPad = useScrollPad(110);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => sortByTitle((vault?.entriesList ?? []).filter((e) => e.totp !== '')), [vault, rev]);
  // Поиск хранилища смотрит и в заметки; ключ TOTP он не ищет.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    if (!vault || query.trim() === '') return all;
    const found = new Set(vault.search(query).map((e) => e.id));
    return all.filter((e) => found.has(e.id));
  }, [all, vault, query]);

  return (
    <Screen bleed>
      <ScreenHeader title={CODES_TITLE} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingBottom: scrollPad }]} keyboardShouldPersistTaps="handled">
        {all.length === 0 ? (
          <>
            <Body muted>{CODES_EMPTY}</Body>
            <Button title={SCAN_GOOGLE} onPress={() => useUiStore.getState().setOtpAdd('google')} />
            <Button title={SCAN_SITE} secondary onPress={() => useUiStore.getState().setOtpAdd('site')} />
          </>
        ) : (
          <Field label="Поиск кода" value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
        )}
        {all.length > 0 && shown.length === 0 ? <Body muted>Ничего не найдено.</Body> : null}
        {shown.length > 0 ? (
          <Group inset={68}>
            {shown.map((e) => {
              const v = totpView(e.totp, now);
              const copy = v.state === 'ok' ? () => {
                // Код — на момент нажатия, а не последней отрисовки.
                const fresh = totpView(e.totp, Date.now());
                if (fresh.state !== 'ok') return;
                void secretClipboard.copy(fresh.code);
                showToast(`Код скопирован · очистится через ${CLIPBOARD_CLEAR_MS / 1000} с`);
              } : undefined;
              return (
                <View key={e.id} style={s.row}>
                  <Tap accessibilityRole="button" accessibilityLabel={`Копировать код: ${e.title}`} disabled={!copy} onPress={copy} style={s.main}>
                    <Avatar title={e.title} icon={e.icon} size={40} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt weight="semibold" size={15} numberOfLines={1}>{e.title}</Txt>
                      {e.username ? <Txt size={13} tone="muted" numberOfLines={1}>{e.username}</Txt> : null}
                      {v.state === 'ok'
                        ? <Text testID={`code-${e.id}`} style={[s.code, { color: t.text }]}>{v.grouped}</Text>
                        : <Txt size={14} tone="danger">{TOTP_INVALID_TEXT}</Txt>}
                    </View>
                    {v.state === 'ok' ? <Txt size={13} weight="semibold" tone={v.secondsRemaining <= 5 ? 'danger' : 'muted'}>{v.secondsRemaining} с</Txt> : null}
                  </Tap>
                  <IconButton icon="chevron" label={`Открыть запись: ${e.title}`} soft={false} onPress={() => useUiStore.getState().openEntry(e.id)} />
                </View>
              );
            })}
          </Group>
        ) : null}
      </ScrollView>
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  page: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingLeft: 16, paddingVertical: 10 },
  code: { fontFamily: monoFamily, fontSize: 24, letterSpacing: 1 },
});
