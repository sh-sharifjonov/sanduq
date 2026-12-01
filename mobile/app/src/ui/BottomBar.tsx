import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, type IconName } from './Icon';
import { Txt } from './components';
import { radius, useTheme } from './theme';

export interface TabItem { key: string; label: string; focused: boolean; onPress: () => void; icon?: IconName }

/** Плавающая нижняя панель: Хранилище · Генератор · Настройки + кнопка «+» (новая запись). */
export function BottomBar({ items, onAdd }: { items: TabItem[]; onAdd?: () => void }) {
  const t = useTheme();
  return (
    <View style={s.wrap} pointerEvents="box-none">
      <View style={[s.bar, { backgroundColor: t.panel, borderColor: t.borderStrong, shadowColor: t.shadow }]}>
        {items.map((i) => (
          <Pressable key={i.key} accessibilityRole="tab" accessibilityState={{ selected: i.focused }}
            accessibilityLabel={i.label} onPress={i.onPress}
            style={[s.tab, i.focused ? { backgroundColor: t.accentSoft } : null]}>
            {i.icon ? <Icon name={i.icon} size={18} color={i.focused ? t.accentText : t.muted} /> : null}
            <Txt weight={i.focused ? 'semibold' : 'medium'} size={13} numberOfLines={1} tone={i.focused ? 'accent' : 'muted'}>
              {i.label}
            </Txt>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Новая запись"
        onPress={onAdd ?? (() => router.push('/vault/entry/edit'))}
        style={[s.add, { backgroundColor: t.accent, shadowColor: t.shadow }]}>
        <Icon name="plus" color={t.onAccent} size={26} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 16, flexDirection: 'row', gap: 10, alignItems: 'center' },
  bar: {
    flex: 1, flexDirection: 'row', height: 56, borderRadius: radius.sheet, borderWidth: 1, padding: 4,
    shadowOpacity: 0.18, shadowRadius: 15, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  tab: { flex: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  add: {
    width: 56, height: 56, borderRadius: radius.sheet, alignItems: 'center', justifyContent: 'center',
    shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
});
