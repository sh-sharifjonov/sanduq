// Слои поверх экрана в том же окне, что и приложение (по образцу diram-mobile): листы, страницы, диалоги, тост.
// Без системных Modal и нативных formSheet: на iOS они перекрывают друг друга и теряют переходы, на Android — нажатия.
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, BackHandler, Dimensions, Easing, Keyboard, PanResponder, Platform, Pressable, StyleSheet, View,
  type PanResponderGestureState, type PressableProps, type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Без нативного драйвера: с ним координаты кнопок внутри выезжающего слоя устаревают и нажатие срабатывает не с первого раза.
export const SPRING = { damping: 26, stiffness: 260, mass: 0.9, useNativeDriver: false } as const;
export const EASE_OUT = { duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false } as const;
export const EASE_IN = { duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: false } as const;

/** «Уменьшить движение» в системе: всё сразу на своих местах. */
let reduced = false;
void AccessibilityInfo.isReduceMotionEnabled()?.then((v) => { reduced = v; }, () => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { reduced = v; });
const spring = (v: Animated.Value, toValue: number, velocity = 0) =>
  (reduced ? timing(v, toValue) : Animated.spring(v, { ...SPRING, toValue, velocity }));
const timing = (v: Animated.Value, toValue: number, ease: typeof EASE_OUT | typeof EASE_IN = EASE_OUT) =>
  Animated.timing(v, { ...ease, ...(reduced ? { duration: 0 } : {}), toValue });

// ---------- Слой ----------
type Entry = [id: string, node: React.ReactNode, modal: boolean];
interface PortalApi { set(id: string, node: React.ReactNode, modal: boolean): void; remove(id: string): void }
const PortalContext = createContext<PortalApi | null>(null);
const KeyboardContext = createContext(0);

/** Корень слоёв: стоит в `app/_layout.tsx`. Слои рисуются над экранами в порядке открытия. */
export function PortalHost({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const api = useMemo<PortalApi>(() => ({
    set: (id, node, modal) => setEntries((e) => {
      const i = e.findIndex((x) => x[0] === id);
      if (i < 0) return [...e, [id, node, modal]];
      const c = [...e];
      c[i] = [id, node, modal];
      return c;
    }),
    remove: (id) => setEntries((e) => (e.some((x) => x[0] === id) ? e.filter((x) => x[0] !== id) : e)),
  }), []);

  // Сколько клавиатура реально перекрывает окно: если система сама сжала окно (Android adjustResize), отступ не нужен.
  const [kb, setKb] = useState(0);
  const [rootH, setRootH] = useState(0);
  const maxH = useRef(0);
  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEv, (e) => setKb(e.endCoordinates?.height ?? 0));
    const b = Keyboard.addListener(hideEv, () => setKb(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  const overlap = kb ? Math.max(0, kb - Math.max(0, maxH.current - rootH)) : 0;
  // Скринридер видит только верхний модальный слой: всё под ним скрыто (iOS и Android).
  const lastModal = entries.map((e) => e[2]).lastIndexOf(true);
  const hidden = (below: number) => (below < lastModal
    ? { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const } : {});

  return (
    <PortalContext.Provider value={api}>
      <KeyboardContext.Provider value={overlap}>
        <View style={{ flex: 1 }} onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > maxH.current) maxH.current = h;
          setRootH(h);
        }}>
          <View style={{ flex: 1 }} {...hidden(-1)}>{children}</View>
          {entries.map(([id, node], i) => (
            <View key={id} style={StyleSheet.absoluteFill} pointerEvents="box-none" {...hidden(i)}>{node}</View>
          ))}
        </View>
      </KeyboardContext.Provider>
    </PortalContext.Provider>
  );
}

let portalSeq = 0;
/** Отдаёт `node` в слой (`modal` — скрыть всё под ним от скринридера). Без PortalHost (тесты экранов) возвращает его, чтобы нарисовать на месте. */
export function usePortal(node: React.ReactElement | null, modal = true): React.ReactElement | null {
  const host = useContext(PortalContext);
  const id = useRef('');
  if (!id.current) id.current = `p${++portalSeq}`;
  useLayoutEffect(() => {
    if (!host) return;
    if (node) host.set(id.current, node, modal);
    else host.remove(id.current);
  });
  useEffect(() => () => host?.remove(id.current), [host]);
  return host ? null : node;
}

/** Системная «Назад» (Android) закрывает самый верхний слой: обработчик, добавленный последним, вызывается первым. */
export function useBack(active: boolean, handler: () => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { ref.current(); return true; });
    return () => sub.remove();
  }, [active]);
}

/** Высота клавиатуры, на которую нужно поднять содержимое слоя. */
export const useKeyboardHeight = () => useContext(KeyboardContext);

/** Держит слой смонтированным, пока идёт анимация закрытия. */
function usePresence(visible: boolean, animateIn: () => void, animateOut: (done: () => void) => void): boolean {
  const [mounted, setMounted] = useState(visible);
  const shown = useRef(visible);
  shown.current = visible;
  useEffect(() => {
    if (visible) { setMounted(true); return; }
    // Открыли снова, пока слой уезжал, — не размонтировать.
    if (mounted) animateOut(() => { if (!shown.current) setMounted(false); });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mounted && visible) requestAnimationFrame(animateIn); }, [mounted, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return mounted;
}

// ---------- Нижний лист ----------
// Выезжает пружиной, тянется за пальцем и смахивается вниз: за шапку — всегда, за содержимое — когда оно прокручено к началу.
export interface SheetGesture { scrollTop: React.MutableRefObject<number>; header: object; close: () => void }
export const SheetGestureContext = createContext<SheetGesture | null>(null);

export function SheetFrame({ visible, onClose, overlay, children }:
  { visible: boolean; onClose: () => void; overlay: string; children: React.ReactNode }) {
  const H0 = Dimensions.get('window').height;
  const y = useRef(new Animated.Value(H0)).current;
  const sheetH = useRef(H0);
  const [h, setH] = useState(H0);
  const scrollTop = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const mounted = usePresence(
    visible,
    () => spring(y, 0).start(),
    (done) => timing(y, sheetH.current + 40, EASE_IN).start(done),
  );
  const close = () => onCloseRef.current();
  useBack(mounted && visible, close);
  // Лист возвращается на место; если владелец его закрыл (visible=false), анимацию закрытия запустит usePresence поверх этой.
  const release = (g: PanResponderGestureState) => {
    if (g.dy > Math.min(160, sheetH.current * 0.3) || g.vy > 0.9) close();
    spring(y, 0, g.vy).start();
  };
  const move = (g: PanResponderGestureState) => y.setValue(g.dy > 0 ? g.dy : g.dy / 5);
  const vertical = (g: PanResponderGestureState) => Math.abs(g.dy) > Math.abs(g.dx) * 1.2;
  const header = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => vertical(g) && Math.abs(g.dy) > 4,
    onPanResponderMove: (_, g) => move(g),
    onPanResponderRelease: (_, g) => release(g),
    onPanResponderTerminate: (_, g) => release(g),
  })).current;
  const body = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => vertical(g) && g.dy > 12 && scrollTop.current <= 0,
    onPanResponderMove: (_, g) => move(g),
    onPanResponderRelease: (_, g) => release(g),
    onPanResponderTerminate: (_, g) => release(g),
  })).current;
  const opacity = y.interpolate({ inputRange: [0, Math.max(1, h)], outputRange: [1, 0], extrapolate: 'clamp' });

  return usePortal(mounted ? (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: overlay, opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityElementsHidden importantForAccessibility="no" />
      </Animated.View>
      <View style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
        <Animated.View {...body.panHandlers}
          onLayout={(e) => { sheetH.current = e.nativeEvent.layout.height; setH(e.nativeEvent.layout.height); }}
          style={{ transform: [{ translateY: y }] }}>
          <SheetGestureContext.Provider value={{ scrollTop, header: header.panHandlers, close }}>{children}</SheetGestureContext.Provider>
        </Animated.View>
      </View>
    </View>
  ) : null);
}

// ---------- Полноэкранная страница ----------
/** Выезжает снизу (новое окно: редактор). `onBack` — системная «Назад»; без него экран ловит её сам. */
export function PageFrame({ visible, onBack, background, children }:
  { visible: boolean; onBack?: () => void; background: string; children: React.ReactNode }) {
  const dist = Dimensions.get('window').height;
  const v = useRef(new Animated.Value(dist)).current;
  const mounted = usePresence(
    visible,
    () => spring(v, 0).start(),
    (done) => timing(v, dist, EASE_IN).start(done),
  );
  useBack(mounted && visible && !!onBack, () => onBack?.());
  return usePortal(mounted ? (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={{ flex: 1, backgroundColor: background, transform: [{ translateY: v }] }}>{children}</Animated.View>
    </View>
  ) : null);
}

// ---------- Диалог по центру ----------
export function DialogFrame({ visible, onClose, overlay, children }:
  { visible: boolean; onClose: () => void; overlay: string; children: React.ReactNode }) {
  const a = useRef(new Animated.Value(0)).current;
  const kb = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const mounted = usePresence(
    visible,
    () => timing(a, 1).start(),
    (done) => timing(a, 0, EASE_IN).start(done),
  );
  useBack(mounted && visible, onClose);
  const scale = a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  return usePortal(mounted ? (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: overlay, opacity: a }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityElementsHidden importantForAccessibility="no" />
      </Animated.View>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, paddingTop: insets.top + 12, paddingBottom: (kb || insets.bottom) + 12 }} pointerEvents="box-none">
        <Animated.View style={{ flexShrink: 1, opacity: a, transform: [{ scale }] }}>{children}</Animated.View>
      </View>
    </View>
  ) : null);
}

// ---------- Нижняя панель ----------
export const BAR_HEIGHT = 68;
/** Отступ панели от нижнего края экрана и её верхняя граница (для тоста и прокрутки под панелью). */
export const barBottom = (inset: number): number => Math.max(inset, 12) + 8;
export const barTop = (inset: number): number => barBottom(inset) + BAR_HEIGHT;
/** «+» над панелью; отступ списка — чтобы последняя строка прокручивалась выше кнопки. */
export const FAB_SIZE = 56;
export const FAB_GAP = 14;
export const FAB_SCROLL_PAD = 110 + FAB_SIZE + FAB_GAP;

// ---------- Мелкие анимации ----------
/** Смена вкладки на месте (как в diram): новое содержимое проявляется и чуть поднимается; так же — при открытии хранилища. */
export function FadeSwitch({ k, children }: { k: string; children: React.ReactNode }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.setValue(0);
    timing(a, 1).start();
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  const ty = a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  return <Animated.View style={{ flex: 1, opacity: a, transform: [{ translateY: ty }] }}>{children}</Animated.View>;
}

const APressable = Animated.createAnimatedComponent(Pressable);
/** Кнопка, которая слегка «вдавливается» при нажатии (FAB, крупные кнопки). */
export function PressScale({ style, children, scale = 0.93, onPressIn, onPressOut, ...p }:
  Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children?: React.ReactNode; scale?: number }) {
  const s = useRef(new Animated.Value(1)).current;
  const to = (v: number) => reduced ? undefined : Animated.spring(s, { toValue: v, damping: 18, stiffness: 420, mass: 0.5, useNativeDriver: Platform.OS !== 'web' }).start();
  return (
    <APressable {...p}
      onPressIn={(e) => { to(scale); onPressIn?.(e); }}
      onPressOut={(e) => { to(1); onPressOut?.(e); }}
      style={[style, { transform: [{ scale: s }] }]}>
      {children}
    </APressable>
  );
}

export function useAnimatedValue(target: number): Animated.Value {
  const v = useRef(new Animated.Value(target)).current;
  useEffect(() => { timing(v, target).start(); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

/** Сдвиг по X: поле вздрагивает, когда появляется ошибка (перед каждой попыткой её сбрасывают в null). */
export function useShake(error: string | null): Animated.Value {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!error || reduced) return;
    Animated.sequence([-7, 6, -4, 0].map((toValue) => Animated.timing(x, { toValue, duration: 55, useNativeDriver: false }))).start();
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  return x;
}
