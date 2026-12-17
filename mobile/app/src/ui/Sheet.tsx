import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { radius, useTheme } from './theme';
import { Tap } from './components';
import { Icon } from './Icon';

/** Нижний лист 3.0 (экраны 24–31): затемнение, ручка, крестик. Касание фона и «Назад» на Android — `onClose`. */
export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityElementsHidden importantForAccessibility="no" style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }]} onPress={onClose} />
        <View style={[s.sheet, { backgroundColor: t.sheet }]}>
          <View style={[s.handle, { backgroundColor: t.handle }]} />
          <Tap accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={4} onPress={onClose} style={[s.close, { backgroundColor: t.bg }]}>
            <Icon name="close" color={t.text} size={18} strokeWidth={2.4} />
          </Tap>
          <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '92%', borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 8, paddingBottom: 24 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  close: { alignSelf: 'flex-end', marginRight: 18, marginTop: 10, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0 },
  content: { paddingHorizontal: 18, gap: 12 },
});
