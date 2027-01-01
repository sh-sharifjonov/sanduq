import React from 'react';
import { View } from 'react-native';
import { useUiStore } from '../store/uiStore';
import { HomeScreen } from './HomeScreen';
import { CodesView, addCodeMenu } from './CodesView';
import { SettingsView } from './SettingsView';
import { AddButton, BottomBar } from './BottomBar';
import { FadeSwitch, useBack } from './motion';

/** Экран хранилища с нижней панелью (как в diram): «Записи», «Коды» и «Ещё» сменяются на месте, панель не двигается. */
export function VaultTabs() {
  const tab = useUiStore((s) => s.tab);
  const { setTab } = useUiStore.getState();
  // «Назад» на Android с других вкладок — к записям, а не выход из приложения.
  useBack(tab !== 'records', () => setTab('records'));
  const add = () => {
    const folder = useUiStore.getState().listFolder;
    useUiStore.getState().openEditor(folder ? { folder } : {});
  };
  return (
    <View style={{ flex: 1 }}>
      <FadeSwitch k={tab}>{tab === 'records' ? <HomeScreen /> : tab === 'codes' ? <CodesView /> : <SettingsView />}</FadeSwitch>
      <BottomBar
        items={[
          { key: 'records', label: 'Записи', icon: 'list', focused: tab === 'records', onPress: () => setTab('records') },
          { key: 'codes', label: 'Коды', icon: 'shield', focused: tab === 'codes', onPress: () => setTab('codes') },
          { key: 'more', label: 'Ещё', icon: 'more', focused: tab === 'more', onPress: () => setTab('more') },
        ]} />
      {tab === 'records' ? <AddButton label="Новая запись" onPress={add} /> : null}
      {tab === 'codes' ? <AddButton label="Добавить код" onPress={addCodeMenu} /> : null}
    </View>
  );
}
