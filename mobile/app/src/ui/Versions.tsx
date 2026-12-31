// «Прошлые версии» (UI.md §3, SYNC.md): список ревизий Drive → просмотр → возврат записей обычными правками; для повреждённого
// файла — его замена. Открытая версия — отдельный Vault: блокируется при выходе со страницы и при автоблокировке (размонтирование).
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import type { Vault } from '../../../../packages/core/src/sanduq';
import { compareVersion, type VersionItem } from '../../../../packages/core/src/restore';
import type { RemoteVersion, VersionList } from '../../../../packages/sync/src/syncTypes';
import { syncController, useSyncStatus } from '../sync/runtime';
import { useUiStore } from '../store/uiStore';
import { useVaultStore } from '../store/vaultStore';
import { Body, Button, Group, MasterPasswordField, Row, Screen, ScreenHeader, Tap, Txt, useScrollPad } from './components';
import { Icon } from './Icon';
import { useBack } from './motion';
import { monoFamily, useTheme } from './theme';
import { confirmDialog } from './widgets';
import {
  REPAIR_CONFIRM, REPAIR_LABEL, REPAIR_TEXT, VERSIONS_EMPTY, VERSIONS_INTRO, VERSIONS_NO_FILE, VERSIONS_TITLE, VERSION_OTHER,
  VERSION_PASSWORD_HINT, itemStateText, repairText, restoreConfirmText, versionDate, versionOpenError, versionSummary,
} from './versionsText';

export interface OpenedVersion { vault: Vault; version: RemoteVersion; otherVault: boolean }

/** Список и, если ключи хранилища не подошли, пароль той версии. `onOpened` забирает vault; её текст ошибки показываем здесь. */
export function VersionPicker({ onOpened }: { onOpened: (v: OpenedVersion) => Promise<string | null> | void }) {
  const [list, setList] = useState<VersionList | null>(null);
  const [asking, setAsking] = useState<RemoteVersion | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const load = () => {
    setList(null);
    syncController.listVersions().then((l) => { if (live.current) setList(l); }, () => { if (live.current) setList({ status: 'offline' }); });
  };
  useEffect(() => {
    live.current = true;
    load();
    return () => { live.current = false; };
  }, []);

  const open = async (version: RemoteVersion, attempt?: string) => {
    if (busy) return;
    setBusy(true); setError(null);
    // Argon2 синхронный: даём UI показать индикатор перед вычислением.
    if (attempt !== undefined) await new Promise((r) => setTimeout(r, 50));
    let message: string | null = null;
    try {
      const r = await syncController.openVersion(version, attempt);
      if (r.status === 'opened') {
        if (!live.current) { r.vault.lock(); return; }   // страницу закрыли или хранилище заблокировали
        setPassword('');
        message = await onOpened({ vault: r.vault, version, otherVault: r.otherVault }) ?? null;
      } else if (r.status === 'needsPassword') {
        if (live.current) setAsking(version);
      } else message = versionOpenError[r.status];
    } catch { message = versionOpenError.failed; }
    if (live.current) { setError(message); setBusy(false); }
  };

  if (asking) {
    return (
      <>
        <Txt weight="bold" size={17}>{`Версия от ${versionDate(asking.modifiedTime)}`}</Txt>
        <Body muted>{VERSION_PASSWORD_HINT}</Body>
        <MasterPasswordField label="Мастер-пароль той версии" autoFocus value={password} onChangeText={setPassword} editable={!busy}
          onSubmitEditing={() => { if (password) void open(asking, password); }} textContentType="password" />
        {error ? <Body danger>{error}</Body> : null}
        <Button title="Открыть версию" busy={busy} disabled={password.length === 0} onPress={() => void open(asking, password)} />
        <Button title="К списку версий" secondary disabled={busy} onPress={() => { setAsking(null); setPassword(''); setError(null); }} />
      </>
    );
  }
  if (list === null) return <ActivityIndicator accessibilityLabel="Получаем список из Google Drive…" />;
  if (list.status !== 'ok') {
    return (
      <>
        <Body danger>{versionOpenError[list.status]}</Body>
        <Button title="Попробовать снова" secondary onPress={load} />
      </>
    );
  }
  if (list.versions === null) return <Body muted>{VERSIONS_NO_FILE}</Body>;
  if (list.versions.every((v) => v.current)) return <Body muted>{VERSIONS_EMPTY}</Body>;
  return (
    <>
      <Body muted>{VERSIONS_INTRO}</Body>
      {error ? <Body danger>{error}</Body> : null}
      {busy ? <ActivityIndicator accessibilityLabel="Открываем версию…" /> : null}
      <Group>
        {list.versions.map((v) => (
          <Row key={v.id} title={versionDate(v.modifiedTime)} subtitle={v.current ? 'Текущая' : null} disabled={busy}
            onPress={v.current ? undefined : () => void open(v)} />
        ))}
      </Group>
    </>
  );
}

function VersionEntry({ item, picked, disabled, onPick }: { item: VersionItem; picked: boolean; disabled: boolean; onPick: () => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const e = item.entry;
  const title = e.title || 'Без названия';
  const rows: [string, string][] = [['Папка', item.folder.join(' › ')], ['Логин', e.username], ['Адрес', e.url], ['Заметки', e.notes],
    ['TOTP', e.totp === '' ? '' : '••••••'], ['Коды восстановления', e.backupCodes.length === 0 ? '' : String(e.backupCodes.length)]];
  return (
    <View>
      <Row title={title} subtitle={itemStateText(item)} onPress={() => { setOpen(!open); setShown(false); }}
        right={item.state === 'same' ? null : (
          <Tap accessibilityRole="checkbox" accessibilityLabel={`Вернуть «${title}»`} accessibilityState={{ checked: picked, disabled }} disabled={disabled}
            hitSlop={10} onPress={onPick} style={[s.check, { borderColor: picked ? t.accent : t.borderStrong, backgroundColor: picked ? t.accent : 'transparent' }]}>
            {picked ? <Icon name="check" color={t.onAccent} size={16} strokeWidth={2.6} /> : null}
          </Tap>
        )} />
      {open ? (
        <View style={s.details}>
          {e.password !== '' ? (
            <View style={s.secret}>
              <View style={{ flex: 1 }}>
                <Txt size={12} tone="muted">Пароль</Txt>
                <Txt size={15} style={{ fontFamily: monoFamily }}>{shown ? e.password : '••••••••'}</Txt>
              </View>
              <Tap accessibilityRole="button" accessibilityLabel={shown ? 'Скрыть пароль' : 'Показать пароль'} hitSlop={8} onPress={() => setShown(!shown)}>
                <Icon name={shown ? 'eyeOff' : 'eye'} color={t.text} />
              </Tap>
            </View>
          ) : null}
          {rows.filter(([, v]) => v !== '').map(([label, value]) => (
            <View key={label}>
              <Txt size={12} tone="muted">{label}</Txt>
              <Txt size={15}>{value}</Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function VersionView({ current, opened, onBack }: { current: Vault; opened: OpenedVersion; onBack: () => void }) {
  const { vault, version, otherVault } = opened;
  const [items, setItems] = useState(() => compareVersion(current, vault));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const differ = items.filter((i) => i.state !== 'same');
  const chosen = differ.filter((i) => picked.has(i.entry.id));
  const changed = (list: VersionItem[]) => list.filter((i) => i.state === 'changed').length;

  const restore = async (list: VersionItem[]) => {
    setBusy(true);
    const r = await useVaultStore.getState().restoreEntries(vault, list.map((i) => i.entry.id));
    if (!live.current) return;
    setItems(compareVersion(current, vault));
    setPicked(new Set());
    setMessage(r.ok ? { text: `Возвращено записей: ${r.value}.`, error: false } : { text: r.message, error: true });
    setBusy(false);
  };
  const ask = (list: VersionItem[]) => {
    if (changed(list) === 0) void restore(list);
    else confirmDialog('Вернуть записи?', restoreConfirmText(changed(list)), 'Вернуть', () => { if (live.current) void restore(list); });
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });

  return (
    <>
      <Txt weight="bold" size={17}>{`Версия от ${versionDate(version.modifiedTime)}`}</Txt>
      {otherVault ? <Body danger>{VERSION_OTHER}</Body> : null}
      <Body muted>{items.length === 0 ? 'В этой версии нет записей.' : versionSummary(differ.length - changed(differ), changed(differ))}</Body>
      {message ? <Body danger={message.error}>{message.text}</Body> : null}
      {differ.length > 0 ? (
        <>
          <Button title={`Вернуть выбранные (${chosen.length})`} busy={busy} disabled={chosen.length === 0} onPress={() => ask(chosen)} />
          <Button title={`Вернуть все удалённые и изменённые (${differ.length})`} secondary disabled={busy} onPress={() => ask(differ)} />
        </>
      ) : null}
      {items.length > 0 ? (
        <Group>
          {[...differ, ...items.filter((i) => i.state === 'same')].map((i) => (
            <VersionEntry key={i.entry.id} item={i} picked={picked.has(i.entry.id)} disabled={busy} onPick={() => toggle(i.entry.id)} />
          ))}
        </Group>
      ) : null}
      <Button title="К списку версий" secondary disabled={busy} onPress={onBack} />
    </>
  );
}

function Repair({ onNeedsPassword }: { onNeedsPassword: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const run = async () => {
    setBusy(true); setResult(null);
    const r = await syncController.repairRemote();
    if (!live.current) return;
    if (r?.status === 'needsPassword') { onNeedsPassword(); return; }   // диалог пароля — под страницей
    setResult(repairText(r)); setBusy(false);
  };
  return (
    <>
      <Body danger>{REPAIR_TEXT}</Body>
      <Button title={REPAIR_LABEL} busy={busy} onPress={() => confirmDialog(REPAIR_LABEL, REPAIR_CONFIRM, 'Заменить файл', () => void run())} />
      {result ? <Body>{result}</Body> : null}
    </>
  );
}

/** Страница поверх хранилища (uiStore.versions). */
export function VersionsPage() {
  const current = useVaultStore((s) => s.vault);
  const corrupted = useSyncStatus((s) => s.indicator === 'remoteCorrupted');
  const wasCorrupted = useRef(corrupted);   // итог остаётся на экране и после исправления
  if (corrupted) wasCorrupted.current = true;
  const [opened, setOpened] = useState<OpenedVersion | null>(null);
  useEffect(() => () => opened?.vault.lock(), [opened]);
  const scrollPad = useScrollPad();
  const close = () => useUiStore.getState().setVersions(false);
  const back = () => (opened ? setOpened(null) : close());
  useBack(true, back);
  return (
    <Screen bleed>
      <ScreenHeader title={VERSIONS_TITLE} onBack={back} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingBottom: scrollPad }]} keyboardShouldPersistTaps="handled">
        {opened && current ? <VersionView current={current} opened={opened} onBack={() => setOpened(null)} /> : (
          <>
            {wasCorrupted.current ? <Repair onNeedsPassword={close} /> : null}
            <VersionPicker onOpened={(v) => { setOpened(v); }} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  page: { gap: 12 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  details: { gap: 10, paddingHorizontal: 16, paddingBottom: 14 },
  secret: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
