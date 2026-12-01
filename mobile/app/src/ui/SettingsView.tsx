import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { syncController, useSyncStatus } from '../sync/runtime';
import { Body, Button, Card, Screen, SectionLabel, Title, Txt } from './components';
import { IconButton } from './widgets';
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <IconButton icon="back" label="Назад" onPress={() => router.back()} />
        <Title>Настройки</Title>
      </View>
      <SectionLabel>Google Drive</SectionLabel>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt tone="muted">{syncStatusText(indicator, lastSyncedAt, Date.now())}</Txt>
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
      <SectionLabel>Безопасность</SectionLabel>
      <Button title="Заблокировать" icon="lock" onPress={() => { lock(); router.replace('/'); }} />
    </Screen>
  );
}
