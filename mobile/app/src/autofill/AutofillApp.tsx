// Окно автозаполнения Android (AutofillActivity, ADR 0014): разблокировка → выбор записи → ответ системе. Свой корень React в том же
// JS, что и приложение, поэтому без expo-router: навигация приложения общая на процесс.
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import { useSettings } from '../store/settingsStore';
import { useVaultStore } from '../store/vaultStore';
import { autolock, installOnce } from '../sync/runtime';
import { LocalVaultStore } from '../sync/LocalVaultStore';
import { Avatar, Body, Button, Card, Screen, ScreenHeader, SectionLabel, Tap, Txt } from '../ui/components';
import { PortalHost } from '../ui/motion';
import { TextField } from '../ui/TextField';
import { fontFamily, fontFiles, radius, useTheme } from '../ui/theme';
import { UnlockForm } from '../ui/UnlockForm';
import { autofill } from './autofill';
import { canFill, choicesFor, confirmText, offered, targetOf, valuesFor, type AutofillRequest } from './model';

export const APP_WARNING = 'Sanduq не может проверить, чьё это приложение. Выбирайте запись, только если открыли его сами и узнаёте имя.';
export const NO_VAULT_TEXT = 'На этом телефоне ещё нет хранилища. Откройте Sanduq и создайте его или войдите в Google.';
export const FILL_FAILED_TEXT = 'Приложение больше не ждёт ответа. Закройте окно и нажмите на поле ещё раз.';
export const EMPTY_ENTRY_TEXT = 'В этой записи нет данных для открытых полей.';
export const NO_CODES_TEXT = 'Записей с одноразовым кодом (TOTP) не нашлось. Ключ TOTP добавляют при правке записи.';

const files = new LocalVaultStore();
const nothing = () => undefined;

/** До первого кадра (register.android.ts): срок автоблокировки мог выйти, пока приложение было в фоне, а событие `active` ещё не пришло. */
export function prepare(): void {
  installOnce();
  autolock.check();
}

export function AutofillApp(request: AutofillRequest) {
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  useEffect(() => { void useSettings.getState().load(); }, []);
  if (!fontsLoaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <PortalHost><AutofillWindow request={request} /></PortalHost>
    </SafeAreaProvider>
  );
}

export function AutofillWindow({ request }: { request: AutofillRequest }) {
  const unlocked = useVaultStore((s) => s.vault !== null);
  const [exists, setExists] = useState<boolean | null>(null);
  useEffect(() => { files.hasVault().then(setExists, () => setExists(false)); }, []);
  const cancel = () => { void autofill.cancel(request.requestId); };

  if (unlocked) return <Chooser request={request} onCancel={cancel} />;
  if (exists === null) return <Screen>{null}</Screen>;
  if (!exists) {
    return (
      <Screen>
        <ScreenHeader title="Автозаполнение" onBack={cancel} backIcon="close" backLabel="Закрыть" />
        <Body muted>{NO_VAULT_TEXT}</Body>
      </Screen>
    );
  }
  const target = targetOf(request);
  return <UnlockForm onUnlocked={nothing} note={`Чтобы заполнить поля: ${target.kind === 'site' ? target.origin : target.packageName}`} />;
}

function Chooser({ request, onCancel }: { request: AutofillRequest; onCancel: () => void }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  const rev = useVaultStore((s) => s.rev);
  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState<VaultEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const target = useMemo(() => targetOf(request), [request]);
  const { matching, others } = useMemo(
    () => choicesFor(offered(!vault ? [] : query.trim() === '' ? vault.entriesList : vault.search(query), request), target),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vault, rev, query, target, request],
  );

  const fill = async (e: VaultEntry) => {
    setError(null);
    const ok = await autofill.fill(request.requestId, ...valuesFor(e, request, Date.now()))
      .catch(() => false);
    if (!ok) { setAsked(null); setError(FILL_FAILED_TEXT); }
  };
  const choose = (e: VaultEntry, matches: boolean) => {
    if (!canFill(e, request)) { setError(EMPTY_ENTRY_TEXT); return; }
    if (matches) void fill(e); else setAsked(e);
  };

  const where = (
    <Card style={s.where}>
      <Txt size={13} tone="muted">{target.kind === 'site' ? 'Сайт' : 'Приложение'}</Txt>
      <Txt weight="bold" size={17} selectable>{target.kind === 'site' ? target.origin : target.packageName}</Txt>
      {target.kind === 'app' ? <Txt size={13} tone="warn">{APP_WARNING}</Txt> : null}
    </Card>
  );

  if (asked) {
    return (
      <Screen>
        <ScreenHeader title="Заполнить?" onBack={() => setAsked(null)} />
        <ScrollView contentContainerStyle={s.list}>
          {where}
          <Card style={s.where}>
            <Txt size={13} tone="muted">Запись</Txt>
            <Txt weight="bold" size={17}>{asked.title}</Txt>
            {asked.username ? <Txt size={13} tone="muted">{asked.username}</Txt> : null}
          </Card>
          <Txt size={15}>{confirmText(asked, target)}</Txt>
        </ScrollView>
        <Button title="Заполнить" onPress={() => { void fill(asked); }} />
        <Button title="Не заполнять" secondary onPress={onCancel} />
      </Screen>
    );
  }

  const sections = [
    { title: 'Для этого сайта', matches: true, data: matching },
    { title: matching.length > 0 ? 'Другие записи' : 'Все записи', matches: false, data: others },
  ].filter((x) => x.data.length > 0);
  return (
    <Screen>
      <ScreenHeader title="Автозаполнение" onBack={onCancel} backIcon="close" backLabel="Закрыть" />
      {where}
      <View style={[s.search, { backgroundColor: t.panel }]}>
        <TextField accessibilityLabel="Поиск" placeholder="Поиск" placeholderTextColor={t.muted} selectionColor={t.accentText}
          value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} autoComplete="off"
          style={[s.searchInput, { color: t.text, fontFamily: fontFamily.regular }]} />
      </View>
      {error ? <Body danger>{error}</Body> : null}
      <SectionList
        sections={sections} keyExtractor={(e) => e.id} style={{ flex: 1 }} contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} stickySectionHeadersEnabled={false}
        ListEmptyComponent={<Body muted>{request.hasCode && query.trim() === '' ? NO_CODES_TEXT : 'Ничего не найдено.'}</Body>}
        renderSectionHeader={({ section }) => <SectionLabel>{section.title}</SectionLabel>}
        renderItem={({ item, section }) => (
          <Tap accessibilityRole="button" accessibilityLabel={item.title} onPress={() => choose(item, section.matches)}
            style={[s.entry, { backgroundColor: t.panel }]}>
            <Avatar title={item.title} icon={item.icon} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt weight="semibold" size={16} numberOfLines={1}>{item.title}</Txt>
              {item.username ? <Txt size={13} tone="muted" numberOfLines={1}>{item.username}</Txt> : null}
            </View>
          </Tap>
        )} />
    </Screen>
  );
}

const s = StyleSheet.create({
  where: { padding: 16, gap: 4 },
  list: { gap: 10, paddingBottom: 14 },
  search: { height: 44, paddingHorizontal: 16, borderRadius: radius.pill, justifyContent: 'center' },
  searchInput: { fontSize: 15, paddingVertical: 0 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.card },
});
