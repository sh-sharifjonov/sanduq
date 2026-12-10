import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import type { FolderNode } from '../../../../packages/core/src/sanduq';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel, ROOT_LABEL } from '../services/vaultView';
import { Body, Button, Screen, Title, Txt } from './components';
import { Icon } from './Icon';
import { PromptModal } from './widgets';
import { radius, useTheme } from './theme';

function flatten(nodes: FolderNode[], out: FolderNode[] = []): FolderNode[] {
  for (const n of nodes) { out.push(n); flatten(n.children, out); }
  return out;
}

/** Выбор папки деревом (модальный экран). Результат — через uiStore.folderPick.onPick. */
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

  const row = (id: string, label: string, depth: number) => (
    <Pressable key={id || 'root'} accessibilityRole="button" accessibilityState={{ selected: current === id }}
      accessibilityLabel={label}
      onPress={() => setSelected(id)}
      style={[{ paddingVertical: 12, paddingLeft: 12 + depth * 18, paddingRight: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.field },
        current === id ? { backgroundColor: t.accentSoft } : null]}>
      <Icon name="folder" color={current === id ? t.accentText : t.muted} />
      <Txt weight={current === id ? 'bold' : 'regular'} size={16} tone={current === id ? 'accent' : 'text'} style={{ flex: 1 }}>{label}</Txt>
      {current === id ? <Icon name="check" color={t.accentText} /> : null}
    </Pressable>
  );

  return (
    <Screen>
      <Title>Папка</Title>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        {row('', ROOT_LABEL, 0)}
        {flatten(vault.folderTree).map((n) => row(n.folder.id, n.folder.name, n.depth))}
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
