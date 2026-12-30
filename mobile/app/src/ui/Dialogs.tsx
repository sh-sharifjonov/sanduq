// Диалоги и меню действий на нижнем листе 3.0 вместо системных Alert. Лист рисуется в слое над всеми экранами (motion.tsx).
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { create } from 'zustand';
import { Sheet } from './Sheet';
import { Button, Group, Tap, Txt } from './components';
import { Icon } from './Icon';
import { useAppInactive } from './PrivacyCover';
import { useTheme } from './theme';

export interface DialogAction { text: string; destructive?: boolean; onPress?: () => void }

export interface DialogRequest {
  title: string;
  message?: string;
  /** `buttons` — кнопки в ряд (последняя — основная); `list` — пункты списком и «Отмена» (меню действий). */
  layout: 'buttons' | 'list';
  actions: DialogAction[];
  /** Закрыт без выбора пункта: затемнение, «Назад», крестик, сворачивание приложения, блокировка. */
  onDismiss?: () => void;
}

interface DialogState { request: DialogRequest | null; open: boolean; show: (r: DialogRequest) => void; close: () => void }

// Запрос живёт в памяти только пока открыт хост (названия записей в тексте); хост при размонтировании очищает стор.
export const useDialogs = create<DialogState>((set, get) => ({
  request: null,
  open: false,
  show: (request) => {
    const prev = get();
    if (prev.open) prev.request?.onDismiss?.();   // вытесненный запрос считается закрытым
    set({ request, open: true });
  },
  close: () => set({ open: false }),
}));

export function showDialog(request: DialogRequest): void {
  useDialogs.getState().show(request);
}

/** Закрыть без выбора пункта. Вызывает `onDismiss`, чтобы состояние синка не зависло на «запрос показан». */
export function dismissDialog(): void {
  const { request, open, close } = useDialogs.getState();
  if (!open || !request) return;
  close();
  request.onDismiss?.();
}

/** Хост — один, в `app/vault/_layout.tsx`: блокировка размонтирует его и стирает запрос. */
export function DialogHost() {
  const t = useTheme();
  const request = useDialogs((s) => s.request);
  const open = useDialogs((s) => s.open);
  // В фоне (переключатель приложений) лист не должен перекрывать PrivacyCover и показывать названия записей.
  const inactive = useAppInactive();

  useEffect(() => { if (inactive) dismissDialog(); }, [inactive]);
  // Уход хоста (блокировка) закрывает запрос и стирает его из памяти: в тексте бывают названия записей.
  useEffect(() => () => { dismissDialog(); useDialogs.setState({ request: null, open: false }); }, []);

  if (!request) return null;
  const choose = (a: DialogAction) => { useDialogs.getState().close(); a.onPress?.(); };
  const last = request.actions.length - 1;
  const destructive = request.layout === 'buttons' && request.actions.some((a) => a.destructive);

  return (
    <Sheet visible={open} onClose={dismissDialog}>
      <View style={[s.head, destructive && s.headCenter]}>
        {destructive ? (
          <View style={[s.badge, { backgroundColor: t.dangerSoft }]}>
            <Icon name="trash" color={t.danger} size={28} strokeWidth={2.2} />
          </View>
        ) : null}
        <Txt accessibilityRole="header" weight="bold" size={20} style={destructive && s.center}>{request.title}</Txt>
        {request.message ? <Txt size={15} tone="muted" style={destructive && s.center}>{request.message}</Txt> : null}
      </View>
      {request.layout === 'list' ? (
        <>
          <Group>
            {request.actions.map((a) => (
              <Tap key={a.text} accessibilityRole="button" accessibilityLabel={a.text} onPress={() => choose(a)} style={s.item}>
                <Txt weight="semibold" size={16} style={{ color: a.destructive ? t.danger : t.text }}>{a.text}</Txt>
              </Tap>
            ))}
          </Group>
          <Button title="Отмена" secondary onPress={dismissDialog} />
        </>
      ) : (
        <View style={s.row}>
          {request.actions.map((a, i) => (
            <View key={a.text} style={s.cell}>
              <Button title={a.text} secondary={i !== last} danger={a.destructive ? 'solid' : undefined} onPress={() => choose(a)} />
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  head: { gap: 8 },
  headCenter: { alignItems: 'center', gap: 10, paddingTop: 8 },
  badge: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, paddingTop: 4 },
  cell: { flex: 1 },
  item: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 18 },
});
