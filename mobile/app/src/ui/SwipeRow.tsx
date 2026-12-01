import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { Icon } from './Icon';
import { Txt } from './components';
import { radius, useTheme } from './theme';
import { isLeftSwipeStart, isSwipeCommit, SWIPE_COMMIT_PX } from '../services/homeModel';

/** Строка со свайпом влево: за ней проявляется подсказка действия, при отпускании за порогом — onSwipe. */
export function SwipeRow({ children, label, onSwipe }: { children: React.ReactNode; label: string; onSwipe: () => void }) {
  const t = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const swipe = useRef(onSwipe);
  swipe.current = onSwipe;
  const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => isLeftSwipeStart(g.dx, g.dy),
    onPanResponderMove: (_e, g) => x.setValue(Math.min(0, Math.max(g.dx, -SWIPE_COMMIT_PX * 1.6))),
    onPanResponderRelease: (_e, g) => { if (isSwipeCommit(g.dx)) swipe.current(); back(); },
    onPanResponderTerminate: back,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [x]);
  return (
    <View>
      <View style={[StyleSheet.absoluteFill, s.hint, { backgroundColor: t.accentSoft }]} pointerEvents="none" accessibilityElementsHidden>
        <Icon name="copy" color={t.accentText} size={18} />
        <Txt size={13} weight="semibold" tone="accent">{label}</Txt>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>{children}</Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  hint: {
    borderRadius: radius.card, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'flex-end', gap: 6, paddingRight: 16,
  },
});
