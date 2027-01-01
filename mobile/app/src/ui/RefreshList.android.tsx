// Системный RefreshControl на Android рисует кружок поверх содержимого, а список под ним стоит. Здесь место под значок — начало самого
// списка, спрятанное прокруткой: потянули — шапка едет за пальцем, значок появляется над ней.
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Dimensions, Easing, FlatList, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { RefreshListProps } from './RefreshList';
import { useTheme } from './theme';

export const REFRESH_GAP = 38;
/** Отпустили, когда скрытым осталось не больше этого, — обновляем. */
const ARMED = 4;
/** Android округляет до пикселей: в покое список может стоять чуть выше REFRESH_GAP. Без допуска settle прокручивал бы его без конца. */
const ROUNDING = 1;
const REST = { x: 0, y: REFRESH_GAP };
const SNAP = [REFRESH_GAP];
const RING = 24, STROKE = 3, R = (RING - STROKE) / 2, LENGTH = 2 * Math.PI * R;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** Кольцо: заполняется, пока тянут; во время обновления — крутящаяся дуга. */
function Ring({ pull, spinning }: { pull: Animated.Value; spinning: boolean }) {
  const t = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!spinning) return undefined;
    spin.setValue(0);
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => { loop.stop(); spin.setValue(0); };
  }, [spinning, spin]);
  const c = { cx: RING / 2, cy: RING / 2, r: R, strokeWidth: STROKE, fill: 'none' };
  return (
    <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '270deg'] }) }] }}>
      <Svg width={RING} height={RING}>
        <Circle {...c} stroke={t.accentSoft} />
        <AnimatedCircle {...c} stroke={t.accentText} strokeLinecap="round" strokeDasharray={[LENGTH, LENGTH]}
          strokeDashoffset={spinning ? LENGTH * 0.7 : pull.interpolate({ inputRange: [0, 1], outputRange: [LENGTH, 0] })} />
      </Svg>
    </Animated.View>
  );
}

export function RefreshList<T>({ header, onRefresh, contentContainerStyle, ...props }: RefreshListProps<T>) {
  const list = useRef<FlatList<T>>(null);
  const y = useRef(0);
  const dragging = useRef(false);
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [height, setHeight] = useState(() => Dimensions.get('window').height);
  const pull = useRef(new Animated.Value(0)).current;

  const settle = (animated = true) => {
    if (!dragging.current && !busy.current && y.current < REFRESH_GAP - ROUNDING) list.current?.scrollToOffset({ offset: REFRESH_GAP, animated });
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
    <FlatList {...props} showsVerticalScrollIndicator={false} ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <>
          <View style={s.gap} importantForAccessibility="no-hide-descendants">
            <Animated.View testID="refresh-indicator" style={{ opacity: pull,
              transform: [{ translateY: pull.interpolate({ inputRange: [0, 1], outputRange: [REFRESH_GAP / 2, 0] }) }] }}>
              <Ring pull={pull} spinning={refreshing} />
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
  // Сверху ещё промежуток Screen (14), поэтому кольцо чуть выше середины своего места; пока оно открыто не всё — едет у карточки (translateY).
  gap: { height: REFRESH_GAP, alignItems: 'center', },
});
