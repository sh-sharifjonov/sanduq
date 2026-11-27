import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from './theme';

export interface TabItem { key: string; label: string; focused: boolean; onPress: () => void }

/** Плавающая нижняя панель: Хранилище · Генератор · Настройки + кнопка «+» (новая запись). */
export function BottomBar({ items, onAdd }: { items: TabItem[]; onAdd?: () => void }) {
  const t = useTheme();
  return (
    <View style={s.wrap} pointerEvents="box-none">
      <View style={[s.bar, { backgroundColor: t.panel, borderColor: t.border }]}>
        {items.map((i) => (
          <Pressable key={i.key} accessibilityRole="tab" accessibilityState={{ selected: i.focused }}
            accessibilityLabel={i.label} onPress={i.onPress} style={s.tab}>
            <Text style={{ color: i.focused ? t.accent : t.muted, fontWeight: i.focused ? '700' : '500', fontSize: 14 }}>
              {i.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Новая запись"
        onPress={onAdd ?? (() => router.push('/vault/entry/edit'))}
        style={[s.add, { backgroundColor: t.accent }]}>
        <Text style={{ color: t.onAccent, fontSize: 28, lineHeight: 30 }}>+</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 16, flexDirection: 'row', gap: 12, alignItems: 'center' },
  bar: { flex: 1, flexDirection: 'row', borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, padding: 6 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  add: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
