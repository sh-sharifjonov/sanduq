import React from 'react';
import { View } from 'react-native';
import { useUiStore } from '../store/uiStore';
import { HomeScreen } from './HomeScreen';
import { SettingsView } from './SettingsView';
import { BottomBar } from './BottomBar';
import { FadeSwitch, useBack } from './motion';

/** Экран хранилища с нижней панелью (как в diram): «Записи» и «Ещё» сменяются на месте, панель не двигается. */
export function VaultTabs() {
  const tab = useUiStore((s) => s.tab);
  const { setTab } = useUiStore.getState();
  // «Назад» на Android с «Ещё» — к записям, а не выход из приложения.
  useBack(tab === 'more', () => setTab('records'));
  const add = () => {
    const folder = useUiStore.getState().listFolder;
    useUiStore.getState().openEditor(folder ? { folder } : {});
  };
  return (
    <View style={{ flex: 1 }}>
      <FadeSwitch k={tab}>{tab === 'records' ? <HomeScreen /> : <SettingsView />}</FadeSwitch>
      <BottomBar
        items={[
          { key: 'records', label: 'Записи', icon: 'list', focused: tab === 'records', onPress: () => setTab('records') },
          { key: 'more', label: 'Ещё', icon: 'more', focused: tab === 'more', onPress: () => setTab('more') },
        ]}
        onAdd={add} />
    </View>
  );
}
