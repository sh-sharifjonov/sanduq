import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { FolderNode } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel, ROOT_LABEL } from '../services/vaultView';
import { Tap, Body, Button, Group, Screen, ScreenHeader, Txt } from './components';
import { Icon } from './Icon';
import { PromptModal } from './widgets';
import { useTheme } from './theme';

function flatten(nodes: FolderNode[], out: FolderNode[] = []): FolderNode[] {
  for (const n of nodes) { out.push(n); flatten(n.children, out); }
  return out;
}

/** Выбор папки деревом (модальный экран) по дизайну 3.0 (экран 11): одна группа-список, выбранная папка с галочкой. Результат — через uiStore.folderPick.onPick. */
export function FolderPicker() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const request = useUiStore((s) => s.folderPick);
  const [selected, setSelected] = useState(request?.selected ?? '');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (request) setSelected(request.selected); }, [request]);
  if (!vault) return <Screen><Body muted>Хранилище заблокировано.</Body></Screen>;

  const live = vault.resolve();
  const current = live.isLive(selected) ? selected : '';   // выбранную папку могли удалить

  const choose = () => {
    request?.onPick(current);
    useUiStore.getState().clearFolderPick();
    router.back();
  };
  const create = async (name: string) => {
    const r = await useVaultStore.getState().addFolder(name, current);
    if (r.ok) { setSelected(r.value.id); setCreating(false); setError(null); } else setError(r.message);
  };

  const row = (id: string, label: string, depth: number) => {
    const on = current === id;
    return (
      <Tap key={id || 'root'} accessibilityRole="button" accessibilityState={{ selected: on }}
        accessibilityLabel={label}
        onPress={() => setSelected(id)}
        style={[s.row, { paddingLeft: 14 + depth * 18 }]}>
        <View style={[s.icon, { backgroundColor: on ? t.accentSoft : t.sunken }]}>
          <Icon name="folder" color={on ? t.accentText : t.muted} size={20} />
        </View>
        <Txt weight={on ? 'bold' : 'regular'} size={16} tone={on ? 'accent' : 'text'} style={{ flex: 1 }}>{label}</Txt>
        {on ? <Icon name="check" color={t.accentText} /> : null}
      </Tap>
    );
  };

  return (
    <Screen>
      <ScreenHeader title="Папка" />
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        <Group inset={68}>
          {[row('', ROOT_LABEL, 0), ...flatten(vault.folderTree).map((n) => row(n.folder.id, n.folder.name, n.depth))]}
        </Group>
      </ScrollView>
      <View style={{ gap: 10 }}>
        <Button title={`＋ Новая папка в «${pathLabel(vault, current)}»`} secondary
          onPress={() => { setError(null); setCreating(true); }} />
        <Button title="Выбрать" onPress={choose} />
        <Button title="Отмена" secondary onPress={() => { useUiStore.getState().clearFolderPick(); router.back(); }} />
      </View>
      <PromptModal visible={creating} title="Новая папка" confirmLabel="Создать" error={error}
        onSubmit={(v) => void create(v)} onCancel={() => setCreating(false)} />
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingRight: 14 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
