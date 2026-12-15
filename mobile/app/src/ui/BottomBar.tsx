import React from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, type IconName } from './Icon';
import { Tap, Txt } from './components';
import { useTheme } from './theme';

export interface TabItem { key: string; label: string; focused: boolean; onPress: () => void; icon?: IconName }

/** Плавающая нижняя панель: Хранилище · Генератор · Настройки + кнопка «+» (новая запись). */
export function BottomBar({ items, onAdd }: { items: TabItem[]; onAdd?: () => void }) {
  const t = useTheme();
  return (
    <View style={s.wrap} pointerEvents="box-none">
      <View style={[s.bar, { backgroundColor: t.nav, shadowColor: t.shadow }]}>
        {items.map((i) => (
          <Tap key={i.key} accessibilityRole="tab" accessibilityState={{ selected: i.focused }}
            accessibilityLabel={i.label} onPress={i.onPress}
            style={s.tab}>
            {i.icon ? <Icon name={i.icon} size={20} color={i.focused ? t.accent : t.navIcon} /> : null}
            <Txt weight="semibold" size={11} numberOfLines={1} style={{ color: i.focused ? t.accent : t.navIcon }}>
              {i.label}
            </Txt>
          </Tap>
        ))}
      </View>
      <Tap accessibilityRole="button" accessibilityLabel="Новая запись"
        onPress={onAdd ?? (() => router.push('/vault/entry/edit'))}
        style={[s.add, { backgroundColor: t.accent, shadowColor: t.shadow }]}>
        <Icon name="plus" color={t.onAccent} size={26} strokeWidth={2.4} />
      </Tap>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 24, flexDirection: 'row', gap: 10, alignItems: 'center' },
  bar: {
    flex: 1, flexDirection: 'row', height: 64, borderRadius: 32, padding: 4,
    shadowOpacity: 0.18, shadowRadius: 15, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  tab: { flex: 1, minHeight: 48, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 3 },
  add: {
    width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
});
