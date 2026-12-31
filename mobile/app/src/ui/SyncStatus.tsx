// Индикатор синхронизации в шапке хранилища и диалоги синка («нужен пароль», «файл пропал»).
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { syncController, useSyncStatus } from '../sync/runtime';
import type { SyncIndicator } from '../sync/SyncController';
import { MISSING_TRASH_HINT, OVERWRITE_CONFIRM, OVERWRITE_LABEL, SIGN_IN_FAILED_TEXT, syncDetailText, syncStatusText } from './syncText';
import { confirmDialog, PromptModal } from './widgets';
import { showDialog } from './Dialogs';
import { useUiStore } from '../store/uiStore';
import { PICK_VERSION } from './versionsText';
import { Tap, Txt } from './components';
import { radius, useTheme } from './theme';

/** Войти в Google; результат — текст ошибки или null. */
export async function signInWithMessage(): Promise<string | null> {
  const r = await syncController.signIn();
  return r.ok ? null : SIGN_IN_FAILED_TEXT[r.reason];
}

export function confirmOverwrite(): void {
  confirmDialog(OVERWRITE_LABEL, OVERWRITE_CONFIRM, 'Заменить', () => { void syncController.overwriteRemote(); });
}

/** Действие по тапу на статус. */
export function onSyncStatusPress(indicator: SyncIndicator, notify: (text: string) => void = (t) => showDialog({ title: 'Синхронизация', message: t, layout: 'buttons', actions: [{ text: 'OK' }] })): void {
  switch (indicator) {
    case 'needsPassword': syncController.openPasswordPrompt(); return;
    case 'remoteMissing': syncController.openMissingPrompt(); return;
    case 'signedOut':
    case 'authRequired':
    case 'accessRevoked':
      showDialog({ title: 'Google Drive', message: syncDetailText[indicator], layout: 'buttons', actions: [
        { text: 'Отмена' },
        { text: 'Войти в Google', onPress: () => { void signInWithMessage().then((m) => { if (m) notify(m); }); } },
      ] });
      return;
    case 'differentVault':
      showDialog({ title: 'Другое хранилище в Drive', message: syncDetailText.differentVault, layout: 'buttons', actions: [
        { text: 'Отмена' },
        { text: OVERWRITE_LABEL, destructive: true, onPress: confirmOverwrite },
      ] });
      return;
    case 'remoteCorrupted':
      showDialog({ title: 'Файл в Drive повреждён', message: syncDetailText.remoteCorrupted, layout: 'buttons', actions: [
        { text: 'Отмена' },
        { text: PICK_VERSION, onPress: () => useUiStore.getState().setVersions(true) },
      ] });
      return;
    case 'notConfigured': case 'updateRequired': case 'error':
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
    <Tap accessibilityRole="button" accessibilityLabel={`Синхронизация: ${text}`} onPress={() => onSyncStatusPress(indicator)}
      hitSlop={8} style={[s.pill, { backgroundColor: bad ? t.dangerSoft : indicator === 'synced' ? t.okSoft : t.accentSoft }]}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Txt numberOfLines={1} weight="semibold" size={12} style={{ color, flexShrink: 1 }}>{text}</Txt>
    </Tap>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, maxWidth: '100%' },
  dot: { width: 6, height: 6, borderRadius: 3 },
});

/** Диалоги синка; монтируется один раз над экранами разблокированного хранилища. */
export function SyncDialogs() {
  const { passwordPrompt, passwordWrong, passwordBusy, missingPrompt } = useSyncStatus();
  const [yielded, setYielded] = useState(false);

  useEffect(() => {
    if (!missingPrompt) return;
    const dismiss = () => syncController.dismissMissingPrompt();
    showDialog({
      title: 'Файла нет в Google Drive',
      message: `Файл хранилища пропал из Drive (удалён или вы вошли в другой аккаунт). Загрузить локальную копию заново?\n\n${MISSING_TRASH_HINT}`,
      layout: 'buttons',
      actions: [
        { text: 'Не сейчас', onPress: dismiss },
        { text: 'Загрузить заново', onPress: () => { void syncController.recreateRemote(); } },
      ],
      onDismiss: dismiss,
    });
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
