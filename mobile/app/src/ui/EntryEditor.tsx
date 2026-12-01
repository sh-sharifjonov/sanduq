import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel } from '../services/vaultView';
import {
  addTags, canSave, emptyForm, formFromEntry, isDirty, removeTag, suggestTags, toDraft, type EntryForm,
} from '../services/entryForm';
import { Body, Button, Field, Screen, Title, Txt } from './components';
import { Chip, IconButton, confirmDialog } from './widgets';
import { monoFamily } from './theme';

interface BeforeRemoveEvent { preventDefault(): void; data: { action: unknown } }
interface GuardedNavigation {
  addListener(type: 'beforeRemove', cb: (e: BeforeRemoveEvent) => void): () => void;
  dispatch(action: unknown): void;
}

/** Создание (id нет; folder — папка по умолчанию) и правка записи. */
export function EntryEditor({ id, folder }: { id?: string; folder?: string }) {
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const navigation = useNavigation() as unknown as GuardedNavigation;
  const existing = id ? vault?.find(id) : undefined;
  const initial = useRef<EntryForm | null>(null);
  if (initial.current === null && vault) {
    const f = existing ? formFromEntry(existing) : emptyForm(vault.resolve().isLive(folder ?? '') ? folder ?? '' : '');
    initial.current = f;
  }
  const [form, setForm] = useState<EntryForm>(() => initial.current ?? emptyForm());
  const [tagInput, setTagInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const leaving = useRef(false);   // сохранили/удалили/подтвердили выход — предупреждение не нужно

  const dirty = initial.current !== null && (isDirty(form, initial.current) || tagInput.trim() !== '');
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (leaving.current || !dirty) return;
      e.preventDefault();
      confirmDialog('Выйти без сохранения?', 'Несохранённые изменения будут потеряны.', 'Выйти', () => {
        leaving.current = true;
        navigation.dispatch(e.data.action);
      });
    });
  }, [navigation, dirty]);

  if (!vault || (id && !existing)) return <Screen><Body muted>Запись не найдена.</Body></Screen>;

  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const commitTags = (input: string) => { set('tags', addTags(form.tags, input)); setTagInput(''); };

  const save = async () => {
    if (!canSave(form) || saving) return;
    setSaving(true);
    setError(null);
    const finalForm = tagInput.trim() ? { ...form, tags: addTags(form.tags, tagInput) } : form;
    const draft = toDraft(finalForm);
    const r = existing
      ? await useVaultStore.getState().updateEntry({ ...existing, ...draft })
      : await useVaultStore.getState().addEntry(draft);
    setSaving(false);
    if (r.ok) { leaving.current = true; router.back(); } else setError(r.message);
  };

  const remove = () => confirmDialog(
    `Удалить «${existing?.title ?? ''}»?`, 'Это действие синхронизируется на все устройства.', 'Удалить',
    async () => {
      const r = await useVaultStore.getState().deleteEntry(existing!.id);
      if (r.ok) { leaving.current = true; router.back(); } else setError(r.message);
    });

  const pickFolder = () => {
    useUiStore.getState().requestFolderPick({ selected: form.folderId, onPick: (fid) => set('folderId', fid) });
    router.push('/vault/pick-folder');
  };
  const openGenerator = () => {
    useUiStore.getState().requestGenerator({ onUse: (pw) => { set('password', pw); setShowPassword(true); } });
    router.push('/vault/generator-sheet');
  };
  const cancel = () => router.back();   // beforeRemove спросит подтверждение, если есть правки

  const suggestions = suggestTags(vault.tags, form.tags, tagInput);

  return (
    <Screen>
      <View style={s.header}>
        <IconButton icon="close" label="Отмена" onPress={cancel} />
        <View style={{ flex: 1 }}><Title>{existing ? 'Правка' : 'Новая запись'}</Title></View>
        <Button compact title="Сохранить" onPress={() => void save()} disabled={!canSave(form)} busy={saving} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Field label="Название *" value={form.title} onChangeText={(v) => set('title', v)} autoCapitalize="sentences" />
        <View style={{ gap: 6 }}>
          <Txt size={13} tone="muted">Папка</Txt>
          <Button title={pathLabel(vault, form.folderId)} secondary onPress={pickFolder} />
        </View>
        <Field label="Логин" value={form.username} onChangeText={(v) => set('username', v)} />
        <Field label="Пароль" value={form.password} onChangeText={(v) => set('password', v)}
          secureTextEntry={!showPassword} style={{ fontFamily: monoFamily }} />
        <View style={s.row}>
          <View style={{ flex: 1 }}><Button title="Сгенерировать" secondary onPress={openGenerator} /></View>
          <IconButton icon={showPassword ? 'eyeOff' : 'eye'} label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
            onPress={() => setShowPassword((v) => !v)} />
        </View>
        <Field label="Адрес (URL)" value={form.url} onChangeText={(v) => set('url', v)} keyboardType="url" />
        <View style={{ gap: 8 }}>
          <View style={s.tags}>
            {form.tags.map((x) => (
              <Chip key={x} label={`#${x} ✕`} active accessibilityLabel={`Убрать тег ${x}`}
                onPress={() => set('tags', removeTag(form.tags, x))} />
            ))}
          </View>
          <Field label="Теги (через запятую)" value={tagInput}
            onChangeText={(v) => (/[,\s]$/.test(v) ? commitTags(v) : setTagInput(v))}
            onSubmitEditing={() => commitTags(tagInput)} />
          <View style={s.tags}>
            {suggestions.map((x) => (
              <Chip key={x} label={`#${x}`} accessibilityLabel={`Добавить тег ${x}`}
                onPress={() => { set('tags', addTags(form.tags, x)); setTagInput(''); }} />
            ))}
          </View>
        </View>
        <Field label="Заметки" value={form.notes} onChangeText={(v) => set('notes', v)} multiline
          autoCapitalize="sentences" style={{ minHeight: 100, textAlignVertical: 'top' }} />
        {error ? <Body danger>{error}</Body> : null}
        {existing ? <Button title="Удалить запись" secondary onPress={remove} /> : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
