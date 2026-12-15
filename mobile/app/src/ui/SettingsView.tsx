import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { syncController, useSyncStatus } from '../sync/runtime';
import { Body, Button, Card, Screen, SectionLabel, Title, Txt } from './components';
import { Chip, IconButton } from './widgets';
import { AUTOLOCK_OPTIONS_SECONDS, THEME_MODES, useSettings, type ThemeMode } from '../store/settingsStore';
import { biometric } from '../services/biometricRuntime';
import { getSodium } from '../services/sodium';
import { sensitiveClipboardAvailable } from '../services/clipboard';
import { screenGuard } from '../services/screenGuard';
import { buildSupportLines } from '../services/supportInfo';
import { RecoverySettings } from './RecoverySettings';
import { signInWithMessage } from './SyncStatus';
import { syncStatusText } from './syncText';
import { folderLabel } from '../sync/vaultLocation';
import type { OldRevisions } from '../../../../packages/sync/src/syncTypes';

// Настройки: Google Drive, внешний вид (тема), безопасность (автоблокировка, биометрия, «что поддерживается»).
const autolockLabel = (s: number) => (s === 0 ? 'Сразу' : s < 60 ? `${s} с` : `${s / 60} мин`);
const themeLabel = (m: ThemeMode) => (m === 'system' ? 'Системная' : m === 'light' ? 'Светлая' : 'Тёмная');
/** Включение биометрии — только в сессии, открытой мастер-паролем (SECURITY.md §4, срок 7 дней). */
export const BIO_NEEDS_PASSWORD_TEXT = 'Чтобы включить быструю разблокировку, заблокируйте и войдите мастер-паролем.';

export const LOCAL_FOLDER_ANDROID_TEXT = (folder: string | null) =>
  folder ? `Основная копия — в закрытой папке приложения; после каждого сохранения зашифрованный vault.sanduq копируется в «${folder}». Другие приложения с доступом к этой папке могут скопировать файл.`
    : 'Копия лежит в закрытой папке приложения. Можно выбрать папку, куда будет дублироваться зашифрованный файл.';
export const LOCAL_FOLDER_LOST_TEXT = 'Выбранная папка недоступна (доступ отозван или папка удалена): дубль в ней не обновляется. Основная копия цела; выберите папку заново.';
export const LOCAL_FOLDER_MOVE_ERROR = 'Не удалось скопировать файл в папку: прежняя осталась.';
export const LOCAL_FOLDER_INVALID = 'В этой папке лежит vault.sanduq, но это не файл Sanduq. Выберите другую папку.';
export const LOCAL_FOLDER_IMPORTED = 'На устройстве не было копии: файл vault.sanduq из папки принят. Откройте хранилище мастер-паролем.';
export const LOCAL_FOLDER_IOS_TEXT = 'Файл vault.sanduq виден в приложении «Файлы» → На iPhone → Sanduq.';

export function SettingsView() {
  const lock = useVaultStore((s) => s.lock);
  const { indicator, lastSyncedAt, pending } = useSyncStatus();
  const keepLocalCopy = useSettings((s) => s.keepLocalCopy);
  const setKeepLocalCopy = useSettings((s) => s.setKeepLocalCopy);
  const localFolderUri = useSettings((s) => s.localFolderUri);
  const localFolderLost = useSettings((s) => s.localFolderLost);
  const chooseLocalFolder = useSettings((s) => s.chooseLocalFolder);
  const useDefaultLocalFolder = useSettings((s) => s.useDefaultLocalFolder);
  const vault = useVaultStore((s) => s.vault);
  const [message, setMessage] = useState<string | null>(null);
  const autolockSeconds = useSettings((s) => s.autolockSeconds);
  const setAutolockSeconds = useSettings((s) => s.setAutolockSeconds);
  const themeMode = useSettings((s) => s.themeMode);
  const setThemeMode = useSettings((s) => s.setThemeMode);
  const exportVaultKey = useVaultStore((s) => s.exportVaultKey);
  const passwordEnteredAt = useVaultStore((s) => s.passwordEnteredAt);
  const [bio, setBio] = useState<{ available: boolean; enabled: boolean }>({ available: false, enabled: false });
  const [bioMessage, setBioMessage] = useState<string | null>(null);
  const os = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'other';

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
  const signedIn = indicator !== 'signedOut' && indicator !== 'notConfigured' && indicator !== 'authRequired';

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton icon="back" label="Назад" onPress={() => router.back()} />
        <Title>Настройки</Title>
      </View>
      <SectionLabel>Google Drive</SectionLabel>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt tone="muted">{syncStatusText(indicator, lastSyncedAt, Date.now(), pending)}</Txt>
        {message ? <Body danger>{message}</Body> : null}
        <View style={{ gap: 10 }}>
          {signedIn ? (
            <>
              <Button title="Синхронизировать" icon="refresh" secondary onPress={() => { void syncController.refresh(); }} />
              <Button title="Выйти из Google" secondary onPress={() => { void syncController.signOut(); }} />
            </>
          ) : (
            <Button title="Войти в Google" secondary onPress={() => { void signInWithMessage().then(setMessage); }} />
          )}
        </View>
      </Card>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt weight="semibold">Хранить копию на устройстве</Txt>
        <Txt tone="muted" size={13}>{keepLocalCopy
          ? 'Зашифрованная копия лежит на устройстве: хранилище открывается без сети.'
          : 'Копии нет: хранилище читается из Google Drive при каждой разблокировке, без сети открыть его нельзя.'}</Txt>
        <Button title={keepLocalCopy ? 'Не хранить копию' : 'Хранить копию (офлайн-доступ)'} secondary
          onPress={() => { void setKeepLocalCopy(!keepLocalCopy).then(() => syncController.applyKeepCopy(vault)); }} />
        {keepLocalCopy && Platform.OS === 'android' ? (
          <>
            <Txt tone="muted" size={13}>{LOCAL_FOLDER_ANDROID_TEXT(localFolderUri ? folderLabel(localFolderUri) : null)}</Txt>
            {localFolderLost ? <Body danger>{LOCAL_FOLDER_LOST_TEXT}</Body> : null}
            <Button title="Папка для базы…" secondary onPress={() => {
              void chooseLocalFolder().then((r) => setMessage(r === 'error' ? LOCAL_FOLDER_MOVE_ERROR : r === 'invalid' ? LOCAL_FOLDER_INVALID : r === 'imported' ? LOCAL_FOLDER_IMPORTED : null));
            }} />
            {localFolderUri ? <Button title="Не дублировать в папку" secondary onPress={() => {
              void useDefaultLocalFolder().then((r) => setMessage(r === 'error' ? LOCAL_FOLDER_MOVE_ERROR : null));
            }} /> : null}
          </>
        ) : null}
        {keepLocalCopy && Platform.OS === 'ios' ? <Txt tone="muted" size={13}>{LOCAL_FOLDER_IOS_TEXT}</Txt> : null}
      </Card>
      <SectionLabel>Внешний вид</SectionLabel>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt weight="semibold">Тема</Txt>
        <Txt tone="muted" size={13}>Светлая, тёмная или как в системе. Переключение мгновенное.</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {THEME_MODES.map((m) => (
            <Chip key={m} label={themeLabel(m)} active={themeMode === m} onPress={() => { void setThemeMode(m); }}
              accessibilityLabel={`Тема: ${themeLabel(m)}`} />
          ))}
        </View>
      </Card>
      <SectionLabel>Безопасность</SectionLabel>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt weight="semibold">Автоблокировка</Txt>
        <Txt tone="muted" size={13}>Через сколько после ухода в фон блокировать хранилище.</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {AUTOLOCK_OPTIONS_SECONDS.map((s) => (
            <Chip key={s} label={autolockLabel(s)} active={autolockSeconds === s} onPress={() => { void setAutolockSeconds(s); }}
              accessibilityLabel={`Автоблокировка: ${autolockLabel(s)}`} />
          ))}
        </View>
      </Card>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt weight="semibold">Быстрая разблокировка</Txt>
        <Txt tone="muted" size={13}>{bio.available
          ? 'Вместо мастер-пароля — биометрия. Мастер-пароль потребуется снова через 7 дней или после смены биометрии.'
          : 'Биометрия недоступна: на устройстве она не настроена.'}</Txt>
        {bioMessage ? <Body danger>{bioMessage}</Body> : null}
        {bio.available || bio.enabled ? (
          <Button title={bio.enabled ? 'Отключить' : os === 'ios' ? 'Включить Face ID' : 'Включить по отпечатку'}
            secondary onPress={() => { void toggleBio(); }} />
        ) : null}
      </Card>
      <RecoverySettings drive={signedIn} />
      {signedIn ? <OldRevisionsCard refresh={lastSyncedAt} /> : null}
      <Card style={{ padding: 16, gap: 10 }}>
        <Txt weight="semibold">Что поддерживается на этом устройстве</Txt>
        {buildSupportLines({ guard: screenGuard, sensitiveClipboard: sensitiveClipboardAvailable, biometricAvailable: bio.available, os }).map((l) => (
          <View key={l.title}>
            <Txt weight="semibold" size={13}>{l.title}</Txt>
            <Txt tone="muted" size={13}>{l.text}</Txt>
          </View>
        ))}
      </Card>
      <Button title="Заблокировать" icon="lock" onPress={() => { lock(); router.replace('/'); }} />
    </Screen>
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

/** Ревизии Drive старше ротации, если галочку «Удалить старые версии» сняли (ADR 0008, решение 6). Обновляется после синка. */
function OldRevisionsCard({ refresh }: { refresh: unknown }) {
  const [old, setOld] = useState<OldRevisions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    syncController.oldRevisions().then((r) => { if (live) setOld(r); }, () => undefined);   // нет связи — строку не показываем
    return () => { live = false; };
  }, [refresh]);
  if (!old) return null;
  const remove = async () => {
    setBusy(true); setError(null);
    try { await syncController.deleteOldRevisions(); setOld(null); }
    catch { setError('Не удалось удалить: нет связи с Drive. Попробуйте позже.'); }
    finally { setBusy(false); }
  };
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Txt weight="semibold">Старые версии в Drive</Txt>
      <Txt tone="muted" size={13}>{oldRevisionsText(old)}. Старые версии открываются старым паролем и старым кодом.</Txt>
      {error ? <Body danger>{error}</Body> : null}
      <Button title="Удалить сейчас" secondary busy={busy} onPress={() => { void remove(); }} />
    </Card>
  );
}
