import React from 'react';
import { router } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { Body, Button, Screen, Title } from './components';

// Заглушка: настройки (биометрия, автоблокировка, «что поддерживается») — следующие задачи.
export function SettingsView() {
  const lock = useVaultStore((s) => s.lock);
  return (
    <Screen>
      <Title>Настройки</Title>
      <Body muted>Параметры появятся в следующих версиях.</Body>
      <Button title="Заблокировать" secondary onPress={() => { lock(); router.replace('/'); }} />
    </Screen>
  );
}
