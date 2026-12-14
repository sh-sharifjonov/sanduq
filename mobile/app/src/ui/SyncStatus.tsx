// Индикатор синхронизации в шапке хранилища и диалоги синка («нужен пароль», «файл пропал»).
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { syncController, useSyncStatus } from '../sync/runtime';
import type { SyncIndicator } from '../sync/SyncController';
import { MISSING_TRASH_HINT, OVERWRITE_CONFIRM, OVERWRITE_LABEL, SIGN_IN_FAILED_TEXT, syncDetailText, syncStatusText } from './syncText';
import { PromptModal } from './widgets';
import { Txt } from './components';
import { radius, useTheme } from './theme';

/** Войти в Google; результат — текст ошибки или null. */
export async function signInWithMessage(): Promise<string | null> {
  const r = await syncController.signIn();
  return r.ok ? null : SIGN_IN_FAILED_TEXT[r.reason];
}

export function confirmOverwrite(): void {
  Alert.alert(OVERWRITE_LABEL, OVERWRITE_CONFIRM, [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Заменить', style: 'destructive', onPress: () => { void syncController.overwriteRemote(); } },
  ]);
}

/** Действие по тапу на статус. */
export function onSyncStatusPress(indicator: SyncIndicator, notify: (text: string) => void = (t) => Alert.alert('Синхронизация', t)): void {
  switch (indicator) {
    case 'needsPassword': syncController.openPasswordPrompt(); return;
    case 'remoteMissing': syncController.openMissingPrompt(); return;
    case 'signedOut':
    case 'authRequired':
    case 'accessRevoked':
      Alert.alert('Google Drive', syncDetailText[indicator], [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Войти в Google', onPress: () => { void signInWithMessage().then((m) => { if (m) notify(m); }); } },
      ]);
      return;
    case 'differentVault':
      Alert.alert('Другое хранилище в Drive', syncDetailText.differentVault, [
        { text: 'Отмена', style: 'cancel' },
        { text: OVERWRITE_LABEL, style: 'destructive', onPress: confirmOverwrite },
      ]);
      return;
    case 'notConfigured': case 'remoteCorrupted': case 'updateRequired': case 'error':
      notify(syncDetailText[indicator]!);
      return;
    default:
      void syncController.refresh();
  }
}

/** Статус синка — pill из макета: точка + короткий текст; ошибки — danger. */
export function SyncStatusBadge() {
  const t = useTheme();
  const { indicator, lastSyncedAt, pending } = useSyncStatus();
  const bad = pending || (indicator !== 'idle' && indicator !== 'syncing' && indicator !== 'synced');
  const text = syncStatusText(indicator, lastSyncedAt, Date.now(), pending);
  const color = bad ? t.danger : indicator === 'synced' ? t.ok : t.muted;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Синхронизация: ${text}`} onPress={() => onSyncStatusPress(indicator)}
      hitSlop={8} style={[s.pill, { backgroundColor: bad ? t.dangerSoft : indicator === 'synced' ? t.okSoft : t.accentSoft }]}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Txt numberOfLines={1} weight="semibold" size={12} style={{ color, flexShrink: 1 }}>{text}</Txt>
    </Pressable>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, maxWidth: 190 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});

/** Диалоги синка; монтируется один раз над экранами разблокированного хранилища. */
export function SyncDialogs() {
  const { passwordPrompt, passwordWrong, passwordBusy, missingPrompt } = useSyncStatus();
  const [yielded, setYielded] = useState(false);

  useEffect(() => {
    if (!missingPrompt) return;
    Alert.alert(
      'Файла нет в Google Drive',
      `Файл хранилища пропал из Drive (удалён или вы вошли в другой аккаунт). Загрузить локальную копию заново?\n\n${MISSING_TRASH_HINT}`,
      [
        { text: 'Не сейчас', style: 'cancel', onPress: () => syncController.dismissMissingPrompt() },
        { text: 'Загрузить заново', onPress: () => { void syncController.recreateRemote(); } },
      ],
      { cancelable: true, onDismiss: () => syncController.dismissMissingPrompt() },
    );
  }, [missingPrompt]);

  const submit = (password: string) => {
    // Argon2 синхронный: даём UI показать индикатор перед вычислением.
    setYielded(true);
    setTimeout(() => { void syncController.submitPassword(password).finally(() => setYielded(false)); }, 50);
  };

  return (
    <PromptModal
      visible={passwordPrompt}
      title="Нужен мастер-пароль"
      hint="Хранилище в Drive защищено другим мастер-паролем (его сменили на другом устройстве). Введите новый пароль, чтобы объединить изменения. Если вы не меняли пароль на другом устройстве — не вводите старый и проверьте безопасность Google-аккаунта."
      label="Мастер-пароль"
      secure
      confirmLabel="Объединить"
      busy={passwordBusy || yielded}
      error={passwordWrong ? 'Неверный мастер-пароль.' : null}
      onSubmit={submit}
      onCancel={() => syncController.dismissPasswordPrompt()} />
  );
}
