// Диалоги и меню действий на нижнем листе 3.0 вместо системных Alert. Рисует только самый верхний из смонтированных хостов.
import React, { useEffect, useId } from 'react';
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

interface DialogState { request: DialogRequest | null; open: boolean; hosts: string[]; show: (r: DialogRequest) => void; close: () => void }

// Запрос живёт в памяти только пока открыт хост (названия записей в тексте); хост при размонтировании очищает стор.
export const useDialogs = create<DialogState>((set, get) => ({
  request: null,
  open: false,
  hosts: [],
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

/**
 * Хост стоит в `app/vault/_layout.tsx` и ещё раз на каждом модальном экране: на iOS Modal из layout не показывается
 * поверх formSheet/fullScreenModal, поэтому рисует тот хост, что смонтирован последним.
 */
export function DialogHost() {
  const t = useTheme();
  const request = useDialogs((s) => s.request);
  const open = useDialogs((s) => s.open);
  // В фоне (переключатель приложений) лист не должен перекрывать PrivacyCover и показывать названия записей.
  const inactive = useAppInactive();
  const id = useId();
  const top = useDialogs((s) => s.hosts[s.hosts.length - 1] === id);

  useEffect(() => { if (inactive) dismissDialog(); }, [inactive]);
  // Уход хоста, который показывал лист (закрыли экран, блокировка), закрывает запрос; с последним хостом он стирается из памяти.
  useEffect(() => {
    useDialogs.setState((s) => ({ hosts: [...s.hosts, id] }));
    return () => {
      const { hosts } = useDialogs.getState();
      if (hosts[hosts.length - 1] === id) dismissDialog();
      const rest = hosts.filter((h) => h !== id);
      useDialogs.setState(rest.length ? { hosts: rest } : { hosts: rest, request: null, open: false });
    };
  }, [id]);

  if (!top || !request) return null;
  const choose = (a: DialogAction) => { useDialogs.getState().close(); a.onPress?.(); };
  const last = request.actions.length - 1;
  const destructive = request.layout === 'buttons' && request.actions.some((a) => a.destructive);

  return (
    <Sheet visible={open} onClose={dismissDialog}>
      <View style={s.head}>
        {destructive ? (
          <View style={[s.badge, { backgroundColor: t.dangerSoft }]}>
            <Icon name="trash" color={t.danger} size={28} strokeWidth={2.2} />
          </View>
        ) : null}
        <Txt accessibilityRole="header" weight="bold" size={20} style={s.center}>{request.title}</Txt>
        {request.message ? <Txt size={15} tone="muted" style={s.center}>{request.message}</Txt> : null}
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
  head: { alignItems: 'center', gap: 10, paddingTop: 8 },
  badge: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, paddingTop: 4 },
  cell: { flex: 1 },
  item: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 18 },
});
