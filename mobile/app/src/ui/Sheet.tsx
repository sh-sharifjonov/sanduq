import React, { useContext, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, useTheme } from './theme';
import { Tap, Txt } from './components';
import { Icon } from './Icon';
import { SheetFrame, SheetGestureContext, useKeyboardHeight } from './motion';

/**
 * Нижний лист 3.0 (экраны 02, 24–31): затемнение, ручка, подпись слева и крестик справа (`title` — как «РАБОТА» на карточке записи).
 * Тянется вниз за шапку и за содержимое, прокрученное к началу; закрывается касанием фона и «Назад» на Android.
 */
export function Sheet({ visible, onClose, title, children }:
  { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <SheetFrame visible={visible} onClose={onClose} overlay={t.scrim}>
      <SheetBody title={title} onClose={onClose}>{children}</SheetBody>
    </SheetFrame>
  );
}

function SheetBody({ title, onClose, children }: { title?: string; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  const gesture = useContext(SheetGestureContext);
  // Прокрутка включается, только если содержимое не помещается: иначе жест вниз сразу тянет лист.
  const [boxH, setBoxH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const scrollable = boxH > 0 && contentH > boxH + 1;
  const close = gesture?.close ?? onClose;
  return (
    <View style={[s.sheet, {
      backgroundColor: t.sheet, paddingBottom: kb ? kb + 12 : insets.bottom + 18,
      maxHeight: Dimensions.get('window').height - insets.top - 24,
    }]}>
      <View {...gesture?.header} style={s.head}>
        <View style={[s.handle, { backgroundColor: t.handle }]} />
        <View style={s.headRow}>
          {title ? <Txt size={13} weight="bold" tone="muted" numberOfLines={1} style={s.title}>{title}</Txt> : <View style={{ flex: 1 }} />}
          <Tap accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={4} onPress={close} style={[s.close, { backgroundColor: t.bg }]}>
            <Icon name="close" color={t.text} size={18} strokeWidth={2.4} />
          </Tap>
        </View>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        scrollEnabled={scrollable} scrollEventThrottle={16} overScrollMode="never" bounces={false}
        onLayout={(e) => setBoxH(e.nativeEvent.layout.height)}
        onContentSizeChange={(_, h) => setContentH(h)}
        onScroll={(e) => { if (gesture) gesture.scrollTop.current = e.nativeEvent.contentOffset.y; }}>
        {children}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 8 },
  head: { paddingBottom: 4 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 18, marginTop: 10 },
  title: { flex: 1, textTransform: 'uppercase', letterSpacing: 0.6 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 18, gap: 12, paddingBottom: 6 },
});
