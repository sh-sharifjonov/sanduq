import React, { useState } from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { syncController, useSyncStatus } from '../sync/runtime';
import { Body, Button, Screen, Title } from './components';
import { signInWithMessage } from './SyncStatus';
import { syncStatusText } from './syncText';

// Настройки: пока — Google Drive и блокировка. Биометрия, автоблокировка, «что поддерживается» — следующие задачи.
export function SettingsView() {
  const lock = useVaultStore((s) => s.lock);
  const { indicator, lastSyncedAt } = useSyncStatus();
  const [message, setMessage] = useState<string | null>(null);
  const signedIn = indicator !== 'signedOut' && indicator !== 'notConfigured' && indicator !== 'authRequired';

  return (
    <Screen>
      <Title>Настройки</Title>
      <Body>Google Drive</Body>
      <Body muted>{syncStatusText(indicator, lastSyncedAt, Date.now())}</Body>
      {message ? <Body danger>{message}</Body> : null}
      {signedIn ? (
        <>
          <Button title="Синхронизировать" secondary onPress={() => { void syncController.refresh(); }} />
          <Button title="Выйти из Google" secondary onPress={() => { void syncController.signOut(); }} />
        </>
      ) : (
        <Button title="Войти в Google" secondary onPress={() => { void signInWithMessage().then(setMessage); }} />
      )}
      <Button title="Заблокировать" secondary onPress={() => { lock(); router.replace('/'); }} />
    </Screen>
  );
}
