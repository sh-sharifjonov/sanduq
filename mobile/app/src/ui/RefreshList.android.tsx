// Системный RefreshControl на Android рисует кружок поверх содержимого, а список под ним стоит. Здесь место под значок — начало самого
// списка, спрятанное прокруткой: потянули — шапка едет за пальцем, значок появляется над ней.
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, FlatList, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import { Icon } from './Icon';
import type { RefreshListProps } from './RefreshList';
import { useTheme } from './theme';

export const REFRESH_GAP = 60;
/** Отпустили, когда скрытым осталось не больше этого, — обновляем. */
const ARMED = 12;
const REST = { x: 0, y: REFRESH_GAP };
const SNAP = [REFRESH_GAP];
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

export function RefreshList<T>({ header, onRefresh, contentContainerStyle, ...props }: RefreshListProps<T>) {
  const t = useTheme();
  const list = useRef<FlatList<T>>(null);
  const y = useRef(0);
  const dragging = useRef(false);
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [height, setHeight] = useState(() => Dimensions.get('window').height);
  const pull = useRef(new Animated.Value(0)).current;

  const settle = (animated = true) => {
    if (!dragging.current && !busy.current && y.current < REFRESH_GAP) list.current?.scrollToOffset({ offset: REFRESH_GAP, animated });
  };
  const onScroll = (e: ScrollEvent) => {
    y.current = e.nativeEvent.contentOffset.y;
    pull.setValue(Math.min(1, Math.max(0, (REFRESH_GAP - y.current) / (REFRESH_GAP - ARMED))));
  };
  const onRelease = async (e: ScrollEvent) => {
    dragging.current = false;
    onScroll(e);
    if (busy.current || y.current > ARMED) { settle(); return; }
    busy.current = true;
    setRefreshing(true);
    list.current?.scrollToOffset({ offset: 0, animated: true });
    try { await onRefresh(); } finally {
      busy.current = false;
      setRefreshing(false);
      settle();
    }
  };

  return (
    <FlatList {...props} ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <>
          <View style={s.gap} importantForAccessibility="no-hide-descendants">
            <Animated.View testID="refresh-indicator" style={[s.circle, { backgroundColor: t.panel, opacity: pull,
              transform: [{ translateY: pull.interpolate({ inputRange: [0, 1], outputRange: [REFRESH_GAP / 2, 0] }) }, { scale: pull.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
                { rotate: pull.interpolate({ inputRange: [0, 1], outputRange: ['-180deg', '0deg'] }) }] }]}>
              {refreshing ? <ActivityIndicator size="small" color={t.accentText} /> : <Icon name="refresh" color={t.accentText} size={18} strokeWidth={2.4} />}
            </Animated.View>
          </View>
          {header}
        </>
      }
      // Короткий список тоже должен прокручиваться ровно на спрятанное место.
      contentContainerStyle={[contentContainerStyle, { minHeight: height + REFRESH_GAP }]}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      onContentSizeChange={() => settle(false)}
      contentOffset={REST}
      // Быстрая прокрутка вверх останавливается у шапки и место под значок не открывает.
      snapToOffsets={SNAP} snapToStart={false} snapToEnd={false} overScrollMode="never"
      scrollEventThrottle={16} onScroll={onScroll}
      onScrollBeginDrag={() => { dragging.current = true; }}
      onScrollEndDrag={(e) => void onRelease(e)}
      onMomentumScrollEnd={() => settle()} />
  );
}

const s = StyleSheet.create({
  // Сверху ещё промежуток Screen (14), поэтому кружок чуть выше середины своего места; пока оно открыто не всё — едет у карточки (translateY).
  gap: { height: REFRESH_GAP, alignItems: 'center', paddingTop: 5 },
  circle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
