import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { WORDLIST_ATTRIBUTION } from '../../../../packages/core/src/passphrase';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { VERSIONS_HINT, VERSIONS_TITLE } from './versionsText';
import { googleAccount, syncController, useSyncStatus } from '../sync/runtime';
import { Body, Button, Card, Group, Row, Screen, ScreenHeader, SectionLabel, Tap, Toggle, Txt, useScrollPad } from './components';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import { DialogHead, RadioRow, RecoverySettings } from './RecoverySettings';
import { TrashSheet } from './Trash';
import { QrScanner } from '../../modules/sanduq-qr';
import { recordsWord } from '../services/homeModel';
import { AUTOLOCK_OPTIONS_SECONDS, PALETTES, THEME_MODES, useSettings, type Palette, type ThemeMode } from '../store/settingsStore';
import { biometric } from '../services/biometricRuntime';
import { getSodium } from '../services/sodium';
import { sensitiveClipboardAvailable } from '../services/clipboard';
import { screenGuard } from '../services/screenGuard';
import { buildSupportLines } from '../services/supportInfo';
import { signInWithMessage } from './SyncStatus';
import { syncStatusText } from './syncText';
import { folderLabel } from '../sync/vaultLocation';
import { autofill } from '../autofill/autofill';
import { AutofillSettings } from '../autofill/AutofillSettings';
import type { OldRevisions } from '../../../../packages/sync/src/syncTypes';
import { radius, useTheme } from './theme';

// Настройки по дизайну 3.0 (экран «Ещё»): плитки автоблокировки и темы, группы «Синхронизация», «Защита», «Мастер-пароль и код»,
// листы для выбора и копии на устройстве, «что поддерживается», заблокировать; внизу — нижняя панель.
const autolockLabel = (s: number) => (s === 0 ? 'Сразу' : s < 60 ? `${s} с` : `${s / 60} мин`);
const PALETTE_LABELS: Record<Palette, string> = { emerald: 'Изумруд', graphite: 'Графит', aurora: 'Аврора' };
const themeLabel = (m: ThemeMode) => (m === 'system' ? 'Системная' : m === 'light' ? 'Светлая' : 'Тёмная');
/** Включение биометрии — только в сессии, открытой мастер-паролем (SECURITY.md §4, срок 7 дней). */
export const BIO_NEEDS_PASSWORD_TEXT = 'Чтобы включить быструю разблокировку, заблокируйте и войдите мастер-паролем.';

export const LOCAL_FOLDER_ANDROID_TEXT = (folder: string | null) =>
  folder ? `Основная копия — в закрытой папке приложения; после каждого сохранения зашифрованный vault.sanduq копируется в «${folder}». Другие приложения с доступом к этой папке могут скопировать файл.`
    : 'Копия лежит в закрытой папке приложения. Можно выбрать папку, куда будет дублироваться зашифрованный файл.';
export const LOCAL_FOLDER_LOST_TEXT = 'Выбранная папка недоступна (доступ отозван или папка удалена): дубль в ней не обновляется. Основная копия цела; выберите папку заново.';
export const LOCAL_FOLDER_MOVE_ERROR = 'Не удалось скопировать файл в папку: прежняя осталась.';
export const LOCAL_COPY_FAILED = 'Не удалось изменить копию на устройстве. Проверьте свободное место и повторите.';
export const LOCAL_FOLDER_INVALID = 'В этой папке лежит vault.sanduq, но это не файл Sanduq. Выберите другую папку.';
export const LOCAL_FOLDER_IMPORTED = 'На устройстве не было копии: файл vault.sanduq из папки принят. Откройте хранилище мастер-паролем.';
export const LOCAL_FOLDER_IOS_TEXT = 'Файл vault.sanduq виден в приложении «Файлы» → На iPhone → Sanduq.';

type Dialog = 'autolock' | 'theme' | 'localCopy' | 'trash' | null;

export function SettingsView() {
  const t = useTheme();
  const lock = useVaultStore((s) => s.lock);
  const { indicator, lastSyncedAt, pending } = useSyncStatus();
  const keepLocalCopy = useSettings((s) => s.keepLocalCopy);
  const setKeepLocalCopy = useSettings((s) => s.setKeepLocalCopy);
  const localFolderUri = useSettings((s) => s.localFolderUri);
  const localFolderLost = useSettings((s) => s.localFolderLost);
  const chooseLocalFolder = useSettings((s) => s.chooseLocalFolder);
  const useDefaultLocalFolder = useSettings((s) => s.useDefaultLocalFolder);
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const trashed = vault?.trashList.length ?? 0;
  const [message, setMessage] = useState<string | null>(null);
  const autolockSeconds = useSettings((s) => s.autolockSeconds);
  const setAutolockSeconds = useSettings((s) => s.setAutolockSeconds);
  const siteIcons = useSettings((s) => s.siteIcons);
  const setSiteIcons = useSettings((s) => s.setSiteIcons);
  const themeMode = useSettings((s) => s.themeMode);
  const setThemeMode = useSettings((s) => s.setThemeMode);
  const palette = useSettings((s) => s.palette);
  const setPalette = useSettings((s) => s.setPalette);
  const exportVaultKey = useVaultStore((s) => s.exportVaultKey);
  const passwordEnteredAt = useVaultStore((s) => s.passwordEnteredAt);
  const [bio, setBio] = useState<{ available: boolean; enabled: boolean }>({ available: false, enabled: false });
  const [bioMessage, setBioMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const os = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'other';
  const signedIn = indicator !== 'signedOut' && indicator !== 'notConfigured' && indicator !== 'authRequired';
  const oldRev = useOldRevisions(signedIn, lastSyncedAt);

  const refreshBio = async () => setBio({ available: await biometric.isAvailable(), enabled: await biometric.isEnabled() });
  useEffect(() => { void refreshBio(); }, []);

  const toggleBio = async () => {
    setBioMessage(null);
    if (bio.enabled) { await biometric.disable(); await refreshBio(); return; }
    if (passwordEnteredAt === null) { setBioMessage(BIO_NEEDS_PASSWORD_TEXT); return; }
    const key = exportVaultKey();
    if (!key) return;
    try {
      const ok = await biometric.enable(key, vault!.keyId, passwordEnteredAt);
      setBioMessage(ok ? null : 'Не удалось включить биометрию.');
    } finally {
      (await getSodium()).memzero(key);
    }
    await refreshBio();
  };

  const scrollPad = useScrollPad(110);
  const close = () => setDialog(null);
  const chevron = <Icon name="chevron" color={t.muted} size={16} />;
  const bioTitle = os === 'ios' ? 'Вход по Face ID' : 'Вход по отпечатку';

  return (
    <Screen bleed>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: scrollPad }]} showsVerticalScrollIndicator={false}>
        <ScreenHeader title="Ещё" />

        <View style={s.tiles}>
          <QuickTile icon="timer" label="Автоблокировка" value={autolockLabel(autolockSeconds)} onPress={() => setDialog('autolock')} />
          <QuickTile icon="moon" label="Тема" value={`${themeLabel(themeMode)} · ${PALETTE_LABELS[palette]}`} onPress={() => setDialog('theme')} />
        </View>

        <SectionLabel>Синхронизация</SectionLabel>
        <Group inset={68}>
          <Row icon="cloud" title={signedIn ? 'Google Диск' : 'Войти в Google'}
            subtitle={[signedIn ? googleAccount.email() : null, syncStatusText(indicator, lastSyncedAt, Date.now(), pending)].filter(Boolean).join('\n')}
            onPress={signedIn ? undefined : () => { void signInWithMessage().then(setMessage); }}
            right={signedIn ? <View accessible accessibilityLabel="Подключён" style={[s.badge, { backgroundColor: t.accent }]}><Icon name="check" color={t.onAccent} size={16} strokeWidth={2.6} /></View> : null} />
          {signedIn ? <Row icon="sync" title="Синхронизировать" onPress={() => { void syncController.refresh(); }} /> : null}
          {signedIn ? <Row icon="timer" title={VERSIONS_TITLE} subtitle={VERSIONS_HINT} onPress={() => useUiStore.getState().setVersions(true)} right={chevron} /> : null}
          {signedIn ? <Row icon="external" title="Выйти из Google" onPress={() => { void syncController.signOut(); }} /> : null}
          <Row icon="download" title="Копия на телефоне"
            subtitle={keepLocalCopy ? 'Вкл · открывается без сети' : 'Выкл · без сети не открыть'}
            onPress={() => setDialog('localCopy')} right={chevron} />
          {oldRev.old ? (
            <Row icon="repeat" title="Старые версии в Drive"
              subtitle={`${oldRevisionsText(oldRev.old)}. Старые версии открываются старым паролем и старым кодом.`}
              right={<Button title="Удалить сейчас" danger="soft" compact busy={oldRev.busy} onPress={() => { void oldRev.remove(); }} />} />
          ) : null}
        </Group>
        {oldRev.error ? <Body danger>{oldRev.error}</Body> : null}
        {message ? <Body danger>{message}</Body> : null}

        <SectionLabel>Защита</SectionLabel>
        <Group inset={68}>
          <Row icon="fingerprint" title={bioTitle}
            subtitle={bio.available ? 'Мастер-пароль — раз в 7 дней' : 'Биометрия недоступна на устройстве'}
            right={<Toggle accessibilityLabel={bioTitle} value={bio.enabled} disabled={!bio.available && !bio.enabled}
              onValueChange={() => { void toggleBio(); }} />} />
        </Group>
        {bio.available ? <Txt size={13} tone="muted" style={s.footnote}>Вместо мастер-пароля — биометрия. Мастер-пароль потребуется снова через 7 дней или после смены биометрии.</Txt> : null}
        {bioMessage ? <Body danger>{bioMessage}</Body> : null}

        <AutofillSettings />

        <SectionLabel>Записи</SectionLabel>
        <Group inset={68}>
          <Row icon="trash" title="Корзина" subtitle={trashed > 0 ? `${trashed} ${recordsWord(trashed)}` : 'Пуста'}
            onPress={() => setDialog('trash')} right={chevron} />
          <Row icon="globe" title="Иконки сайтов" subtitle={siteIcons ? 'Загружаются через Google' : 'Новые не загружаются'}
            right={<Toggle accessibilityLabel="Иконки сайтов" value={siteIcons} onValueChange={() => { void setSiteIcons(!siteIcons); }} />} />
        </Group>
        <Txt size={13} tone="muted" style={s.footnote}>Имена сайтов из записей (например, github.com) отправляются в Google. Логины и пароли — нет.</Txt>

        <RecoverySettings drive={signedIn} />

        <SectionLabel>Что поддерживается на этом устройстве</SectionLabel>
        <Card style={s.support}>
          {buildSupportLines({ guard: screenGuard, sensitiveClipboard: sensitiveClipboardAvailable, biometricAvailable: bio.available, autofill: autofill.state() !== 'unsupported', qrScanner: QrScanner !== null, os }).map((l) => (
            <View key={l.title} style={{ gap: 2 }}>
              <Txt weight="semibold" size={13}>{l.title}</Txt>
              <Txt tone="muted" size={13}>{l.text}</Txt>
            </View>
          ))}
        </Card>

        <Txt size={13} tone="muted" style={s.footnote}>{WORDLIST_ATTRIBUTION}</Txt>

        <Button title="Заблокировать" icon="lock" secondary onPress={() => { lock(); router.replace('/'); }} />
      </ScrollView>

      <Sheet visible={dialog === 'trash'} onClose={close} title="Записи">
        <TrashSheet />
      </Sheet>

      <Sheet visible={dialog === 'autolock'} onClose={close} title="Защита">
        <DialogHead title="Автоблокировка" text="Через сколько после ухода в фон блокировать хранилище." />
        <View style={[s.box, { backgroundColor: t.sunken }]}>
          {AUTOLOCK_OPTIONS_SECONDS.map((sec) => (
            <RadioRow key={sec} title={autolockLabel(sec)} checked={autolockSeconds === sec}
              accessibilityLabel={`Автоблокировка: ${autolockLabel(sec)}`} onPress={() => { void setAutolockSeconds(sec); }} />
          ))}
        </View>
        <Button title="Готово" accent onPress={close} />
      </Sheet>

      <Sheet visible={dialog === 'theme'} onClose={close} title="Внешний вид">
        <DialogHead title="Тема" text="Светлая, тёмная или как в системе. Переключение мгновенное." />
        <View style={[s.box, { backgroundColor: t.sunken }]}>
          {THEME_MODES.map((m) => (
            <RadioRow key={m} title={themeLabel(m)} checked={themeMode === m}
              accessibilityLabel={`Тема: ${themeLabel(m)}`} onPress={() => { void setThemeMode(m); }} />
          ))}
        </View>
        <SectionLabel>Цвета</SectionLabel>
        <View style={[s.box, { backgroundColor: t.sunken }]}>
          {PALETTES.map((p) => (
            <RadioRow key={p} title={PALETTE_LABELS[p]} checked={palette === p}
              accessibilityLabel={`Цвета: ${PALETTE_LABELS[p]}`} onPress={() => { void setPalette(p); }} />
          ))}
        </View>
        <Button title="Готово" accent onPress={close} />
      </Sheet>

      <Sheet visible={dialog === 'localCopy'} onClose={close} title="Синхронизация">
        <DialogHead title="Копия на телефоне" />
        <View style={[s.box, { backgroundColor: t.sunken }]}>
          <Row icon="download" title="Хранить копию на устройстве"
            subtitle={keepLocalCopy ? 'Открывать хранилище без сети' : 'Без сети хранилище не открыть'}
            right={<Toggle accessibilityLabel="Хранить копию на устройстве" value={keepLocalCopy}
              onValueChange={() => {
                void setKeepLocalCopy(!keepLocalCopy).then(() => syncController.applyKeepCopy(vault))
                  .then(() => setMessage(null), () => setMessage(LOCAL_COPY_FAILED));
              }} />} />
        </View>
        <Txt size={13} tone="muted">{keepLocalCopy
          ? 'Зашифрованная копия лежит на устройстве: хранилище открывается без сети.'
          : 'Копии нет: хранилище читается из Google Drive при каждой разблокировке, без сети открыть его нельзя.'}</Txt>
        {keepLocalCopy && Platform.OS === 'android' ? (
          <>
            <SectionLabel>Дубль в папку · Android</SectionLabel>
            <View style={[s.box, { backgroundColor: t.sunken }]}>
              <Row icon="folder" title="Папка для базы…" subtitle={localFolderUri ? folderLabel(localFolderUri) : 'Не выбрана'}
                onPress={() => {
                  void chooseLocalFolder().then((r) => setMessage(r === 'error' ? LOCAL_FOLDER_MOVE_ERROR : r === 'invalid' ? LOCAL_FOLDER_INVALID : r === 'imported' ? LOCAL_FOLDER_IMPORTED : null));
                }}
                right={chevron} />
              {localFolderUri ? (
                <Row icon="close" title="Не дублировать в папку"
                  onPress={() => { void useDefaultLocalFolder().then((r) => setMessage(r === 'error' ? LOCAL_FOLDER_MOVE_ERROR : null)); }} />
              ) : null}
            </View>
            <View style={[s.note, { backgroundColor: t.warnSoft }]}>
              <Txt size={13} weight="semibold" style={{ color: t.warn }}>{LOCAL_FOLDER_ANDROID_TEXT(localFolderUri ? folderLabel(localFolderUri) : null)}</Txt>
            </View>
            {localFolderLost ? <Body danger>{LOCAL_FOLDER_LOST_TEXT}</Body> : null}
          </>
        ) : null}
        {keepLocalCopy && Platform.OS === 'ios' ? (
          <>
            <SectionLabel>iPhone</SectionLabel>
            <Txt tone="muted" size={13}>{LOCAL_FOLDER_IOS_TEXT}</Txt>
          </>
        ) : null}
        {message ? <Body danger>{message}</Body> : null}
      </Sheet>
    </Screen>
  );
}

/** Плитка быстрых настроек 3.0: иконка, подпись и текущее значение. */
function QuickTile({ icon, label, value, onPress }: { icon: IconName; label: string; value: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[s.tile, { backgroundColor: t.panel }]}>
      <View style={[s.bubble, { backgroundColor: t.sunken }]}><Icon name={icon} color={t.text} size={20} /></View>
      <View style={{ gap: 2 }}>
        <Txt size={12} tone="muted">{label}</Txt>
        <Txt weight="bold" size={17}>{value}</Txt>
      </View>
    </Tap>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
/** «В Drive N версий до смены пароля, Google удалит их сам до ДД.ММ.ГГГГ». */
export function oldRevisionsText(r: OldRevisions): string {
  const n = r.count;
  const word = n % 10 === 1 && n % 100 !== 11 ? 'версия' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'версии' : 'версий';
  const d = new Date(r.until);
  return `В Drive ${n} ${word} до смены пароля, Google удалит их сам до ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Ревизии Drive старше ротации, если галочку «Удалить старые версии» сняли (ADR 0008, решение 6). Только при входе в Google; обновляется после синка. */
function useOldRevisions(enabled: boolean, refresh: unknown) {
  const [old, setOld] = useState<OldRevisions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) { setOld(null); return; }
    let live = true;
    syncController.oldRevisions().then((r) => { if (live) setOld(r); }, () => undefined);   // нет связи — строку не показываем
    return () => { live = false; };
  }, [enabled, refresh]);
  const remove = async () => {
    setBusy(true); setError(null);
    try { await syncController.deleteOldRevisions(); setOld(null); }
    catch { setError('Не удалось удалить: нет связи с Drive. Попробуйте позже.'); }
    finally { setBusy(false); }
  };
  return { old, busy, error, remove };
}

const s = StyleSheet.create({
  content: { gap: 14 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, borderRadius: radius.card, padding: 16, gap: 12, minHeight: 112 },
  bubble: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  footnote: { paddingHorizontal: 6 },
  support: { padding: 16, gap: 10 },
  box: { borderRadius: radius.card, paddingVertical: 4 },
  note: { borderRadius: 20, padding: 14 },
});
