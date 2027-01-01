import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { Tap, Txt } from './components';
import { useTheme } from './theme';
import { useUiStore } from '../store/uiStore';
import { BAR_HEIGHT, PressScale, barBottom } from './motion';

export interface TabItem { key: string; label: string; focused: boolean; onPress: () => void; icon?: IconName }

/** Плавающая нижняя панель 3.0: вкладки и «+» (новая запись или новый код) посередине. */
export function BottomBar({ items, onAdd, addLabel = 'Новая запись' }: { items: TabItem[]; onAdd?: () => void; addLabel?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const half = Math.ceil(items.length / 2);
  const tab = (i: TabItem) => (
    <Tap key={i.key} accessibilityRole="tab" accessibilityState={{ selected: i.focused }} accessibilityLabel={i.label}
      onPress={i.onPress} style={s.tab}>
      {i.icon ? <Icon name={i.icon} size={22} color={i.focused ? t.accent : t.navIcon} /> : null}
      <Txt weight="semibold" size={10} numberOfLines={1} style={{ color: i.focused ? t.accent : t.navIcon }}>{i.label}</Txt>
    </Tap>
  );
  return (
    <View style={[s.bar, { bottom: barBottom(insets.bottom), backgroundColor: t.nav, shadowColor: t.shadow }]}>
      {/* Половины равной ширины: «+» по центру и при нечётном числе вкладок. */}
      <View style={s.half}>{items.slice(0, half).map(tab)}</View>
      <PressScale accessibilityRole="button" accessibilityLabel={addLabel}
        onPress={onAdd ?? (() => useUiStore.getState().openEditor({}))}
        style={[s.add, { backgroundColor: t.accent, shadowColor: t.accentShadow }]}>
        <Icon name="plus" color={t.onAccent} size={26} strokeWidth={2.5} />
      </PressScale>
      <View style={s.half}>{items.slice(half).map(tab)}</View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute', left: 16, right: 16, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6,
    shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.25, shadowRadius: 30, elevation: 8,
  },
  half: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', gap: 3 },
  add: {
    width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 1, shadowRadius: 16, elevation: 6,
  },
});
