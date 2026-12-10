import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel } from '../services/vaultView';
import {
  addTags, canSave, emptyForm, formFromEntry, isDirty, removeTag, suggestTags, toDraft, type EntryForm,
} from '../services/entryForm';
import { PASSWORD_LIMITS, type PasswordOptions } from '../../../../packages/core/src/sanduq';
import { getSodium } from '../services/sodium';
import {
  CHAR_SET_KEYS, CHAR_SET_LABELS, initialOptions, regenerate, setLength, toggleSet,
} from '../services/generatorModel';
import { Body, Button, Field, Screen, StrengthMeter, Title, Txt } from './components';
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
  const [options, setOptions] = useState<PasswordOptions>(initialOptions);   // 20 символов, все наборы
  const typedOwn = useRef(false);   // пользователь сам правил пароль — автогенерация не должна его затирать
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

  // Создание: пароль генерируется сразу (существующий CSPRNG ядра). Он же — «исходное» значение формы,
  // чтобы автогенерация сама по себе не считалась несохранёнными правками.
  const creating = !id;
  useEffect(() => {
    if (!creating) return;
    let cancelled = false;
    void getSodium().then((sodium) => {
      if (cancelled || typedOwn.current) return;
      const pw = regenerate(sodium, initialOptions());
      if (initial.current) initial.current = { ...initial.current, password: pw };
      setForm((f) => (typedOwn.current || f.password ? f : { ...f, password: pw }));
    });
    return () => { cancelled = true; };
  }, [creating]);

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
  const generateWith = async (o: PasswordOptions) => {
    setOptions(o);
    typedOwn.current = false;
    set('password', regenerate(await getSodium(), o));
  };
  const cancel = () => router.back();   // beforeRemove спросит подтверждение, если есть правки

  const suggestions = suggestTags(vault.tags, form.tags, tagInput);

  return (
    <Screen>
      <View style={s.header}>
        <Button compact secondary title="Отмена" onPress={cancel} />
        <View style={{ flex: 1 }}><Title>{existing ? 'Правка' : 'Новая запись'}</Title></View>
        <Button compact title="Сохранить" onPress={() => void save()} disabled={!canSave(form)} busy={saving} />
      </View>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Field label="Название *" value={form.title} onChangeText={(v) => set('title', v)} autoCapitalize="sentences" />
        <Field label="Логин" value={form.username} onChangeText={(v) => set('username', v)} autoCapitalize="none" />
        <Field label="Сайт" value={form.url} onChangeText={(v) => set('url', v)} keyboardType="url" autoCapitalize="none" />
        <Field label="Пароль" value={form.password}
          onChangeText={(v) => { typedOwn.current = true; set('password', v); }}
          secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} style={{ fontFamily: monoFamily }} />
        <StrengthMeter password={form.password} />
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Button title="Сгенерировать заново" secondary icon="refresh" onPress={() => void generateWith(options)} />
          </View>
          <IconButton icon={showPassword ? 'eyeOff' : 'eye'} label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
            onPress={() => setShowPassword((v) => !v)} />
        </View>
        <View style={s.row}>
          <Txt size={15} style={{ flex: 1 }}>Длина: <Txt testID="gen-length" size={15}>{options.length}</Txt></Txt>
          <IconButton icon="minus" label="Короче" onPress={() => void generateWith(setLength(options, options.length - 1))} />
          <IconButton icon="plus" label="Длиннее" onPress={() => void generateWith(setLength(options, options.length + 1))} />
        </View>
        <Txt size={12} tone="muted">От {PASSWORD_LIMITS.minLength} до {PASSWORD_LIMITS.maxLength} символов</Txt>
        <View style={s.tags}>
          {CHAR_SET_KEYS.map((k) => (
            <Chip key={k} label={CHAR_SET_LABELS[k]} active={options[k]} accessibilityLabel={`Набор ${CHAR_SET_LABELS[k]}`}
              onPress={() => void generateWith(toggleSet(options, k))} />
          ))}
        </View>
        <View style={{ gap: 6 }}>
          <Txt size={13} tone="muted">Папка</Txt>
          <Button title={pathLabel(vault, form.folderId)} secondary onPress={pickFolder} />
        </View>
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
