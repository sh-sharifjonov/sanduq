import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { Tap, Txt } from './components';
import { useTheme } from './theme';
import { BAR_HEIGHT, FAB_GAP, FAB_SIZE, PressScale, barBottom, barTop } from './motion';

export interface TabItem { key: string; label: string; focused: boolean; onPress: () => void; icon?: IconName }

/** Плавающая нижняя панель 3.0: только вкладки. */
export function BottomBar({ items }: { items: TabItem[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tab = (i: TabItem) => (
    <Tap key={i.key} accessibilityRole="tab" accessibilityState={{ selected: i.focused }} accessibilityLabel={i.label}
      onPress={i.onPress} style={s.tab}>
      {i.icon ? <Icon name={i.icon} size={22} color={i.focused ? t.accent : t.navIcon} /> : null}
      <Txt weight="semibold" size={10} numberOfLines={1} style={{ color: i.focused ? t.accent : t.navIcon }}>{i.label}</Txt>
    </Tap>
  );
  return (
    <View style={[s.bar, { bottom: barBottom(insets.bottom), backgroundColor: t.nav, shadowColor: t.shadow }]}>
      {items.map(tab)}
    </View>
  );
}

/** «+» справа внизу, над панелью: новая запись или новый код. Списку под ней нужен отступ `useScrollPad(FAB_SCROLL_PAD)`. */
export function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View testID="add-slot" style={[s.addSlot, { bottom: barTop(insets.bottom) + FAB_GAP }]}>
      <PressScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
        style={[s.add, { backgroundColor: t.accent, shadowColor: t.accentShadow }]}>
        <Icon name="plus" color={t.onAccent} size={26} strokeWidth={2.5} />
      </PressScale>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute', left: 16, right: 16, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6,
    shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.25, shadowRadius: 30, elevation: 8,
  },
  tab: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center', gap: 3 },
  addSlot: { position: 'absolute', right: 16 },
  add: {
    width: FAB_SIZE, height: FAB_SIZE, borderRadius: FAB_SIZE / 2, alignItems: 'center', justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 1, shadowRadius: 16, elevation: 6,
  },
});
