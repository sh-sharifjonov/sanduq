// Корзина (ADR 0013): диалог удаления записи и список удалённых за 30 дней (Ещё → Записи → Корзина).
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { trashDaysLeft, type VaultEntry } from '../../../../packages/core/src/sanduq';
import { useVaultStore, type ActionResult } from '../store/vaultStore';
import { plural } from '../services/homeModel';
import { showDialog } from './Dialogs';
import { Avatar, Body, Button, Txt } from './components';
import { DialogHead } from './RecoverySettings';
import { IconButton, Toast, confirmDialog, useToast } from './widgets';
import { radius, useTheme } from './theme';

export const TRASH_TEXT = 'Из корзины запись можно вернуть в течение 30 дней. То же произойдёт и на других устройствах.';
export const TRASH_UPDATE_TEXT = 'Обновите Sanduq на всех устройствах и в расширении: пока в корзине что-то есть, старые версии не откроют хранилище.';
export const FOREVER_TEXT = 'Вернуть будет нельзя. То же произойдёт и на других устройствах.';
export const TRASH_HINT = 'Записи хранятся 30 дней со всеми паролями, потом удаляются навсегда.';
export const daysLeftText = (n: number) => `Ещё ${n} ${plural(n, ['день', 'дня', 'дней'])}`;

/** «Удалить» у живой записи: в корзину или сразу навсегда. Первая запись в корзине закрывает файл старым версиям — об этом и предупреждаем. */
export function confirmDelete(entry: VaultEntry, onDone: (r: ActionResult) => void) {
  const { vault, trashEntry, deleteEntry } = useVaultStore.getState();
  showDialog({
    title: `Удалить «${entry.title}»?`,
    message: vault?.trashList.length ? TRASH_TEXT : `${TRASH_TEXT} ${TRASH_UPDATE_TEXT}`,
    layout: 'list',
    actions: [
      { text: 'В корзину', onPress: () => { void trashEntry(entry.id).then(onDone); } },
      { text: 'Удалить навсегда', destructive: true, onPress: () => { void deleteEntry(entry.id).then(onDone); } },
    ],
  });
}

/** Содержимое листа «Корзина». Секреты отсюда не показываются и не копируются: сначала вернуть запись. */
export function TrashSheet() {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const [toast, showToast] = useToast();
  const entries = vault?.trashList ?? [];
  const { restoreEntry, deleteEntry, emptyTrash } = useVaultStore.getState();
  const run = (action: Promise<ActionResult<unknown>>, done: string) => {
    void action.then((r) => showToast(r.ok ? done : r.message));
  };
  return (
    <View style={{ gap: 14 }}>
      <DialogHead title="Корзина" text={TRASH_HINT} />
      {entries.length === 0 ? <Body muted>Корзина пуста.</Body> : (
        <>
          <View style={[s.box, { backgroundColor: t.sunken }]}>
            {entries.map((e, i) => (
              <View key={e.id} style={[s.item, { borderTopColor: t.line, borderTopWidth: i === 0 ? 0 : 1 }]}>
                <Avatar title={e.title} icon={e.icon} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt weight="semibold" size={16} numberOfLines={1}>{e.title}</Txt>
                  {e.username ? <Txt size={13} tone="muted" numberOfLines={1}>{e.username}</Txt> : null}
                  <Txt size={13} tone="muted">{daysLeftText(trashDaysLeft(e))}</Txt>
                </View>
                <Button title="Вернуть" label={`Вернуть: ${e.title}`} compact secondary onPress={() => run(restoreEntry(e.id), 'Запись возвращена')} />
                <IconButton icon="trash" label={`Удалить навсегда: ${e.title}`} soft={false}
                  onPress={() => confirmDialog(`Удалить «${e.title}» навсегда?`, FOREVER_TEXT, 'Удалить', () => run(deleteEntry(e.id), 'Запись удалена'))} />
              </View>
            ))}
          </View>
          <Button title="Очистить корзину" icon="trash" danger="soft" onPress={() => confirmDialog(
            'Очистить корзину?', FOREVER_TEXT, 'Очистить', () => run(emptyTrash(), 'Корзина пуста'))} />
        </>
      )}
      <Toast text={toast} />
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderRadius: radius.card, paddingVertical: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingLeft: 14, paddingRight: 6, paddingVertical: 8 },
});
