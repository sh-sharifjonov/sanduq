import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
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
import { Body, Button, Card, Field, Screen, StrengthMeter, Txt } from './components';
import { Icon } from './Icon';
import { Chip, IconButton, confirmDialog } from './widgets';
import { monoFamily, useTheme } from './theme';

interface BeforeRemoveEvent { preventDefault(): void; data: { action: unknown } }
interface GuardedNavigation {
  addListener(type: 'beforeRemove', cb: (e: BeforeRemoveEvent) => void): () => void;
  dispatch(action: unknown): void;
}

/** Создание (id нет; folder — папка по умолчанию) и правка записи. */
export function EntryEditor({ id, folder }: { id?: string; folder?: string }) {
  const t = useTheme();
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
        <Pressable accessibilityRole="button" accessibilityLabel="Отмена" hitSlop={8} onPress={cancel} style={s.headerSide}>
          <Txt size={16} tone="accent">Отмена</Txt>
        </Pressable>
        <Txt accessibilityRole="header" weight="semibold" size={16}>{existing ? 'Правка' : 'Новая запись'}</Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Сохранить" accessibilityState={{ disabled: !canSave(form) || saving, busy: saving }}
          hitSlop={8} disabled={!canSave(form) || saving} onPress={() => void save()} style={[s.headerSide, { alignItems: 'flex-end', opacity: canSave(form) && !saving ? 1 : 0.5 }]}>
          <Txt size={16} weight="semibold" tone="accent">Сохранить</Txt>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Field bare label="Название *" value={form.title} onChangeText={(v) => set('title', v)} autoCapitalize="sentences" />
          <View style={[s.sep, { backgroundColor: t.line }]} />
          <Field bare label="Логин" value={form.username} onChangeText={(v) => set('username', v)} autoCapitalize="none" />
          <View style={[s.sep, { backgroundColor: t.line }]} />
          <Field bare label="Сайт" value={form.url} onChangeText={(v) => set('url', v)} keyboardType="url" autoCapitalize="none" />
        </Card>
        <Card style={{ gap: 12, paddingBottom: 14 }}>
          <Field bare label="Пароль" value={form.password}
            onChangeText={(v) => { typedOwn.current = true; set('password', v); }}
            secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} style={{ fontFamily: monoFamily, fontSize: 17 }} />
          <View style={s.pad}><StrengthMeter password={form.password} /></View>
          <View style={[s.row, s.pad]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Сгенерировать заново" onPress={() => void generateWith(options)}
              style={[s.regen, { backgroundColor: t.accentSoft }]}>
              <Icon name="refresh" color={t.accentText} size={15} strokeWidth={2.2} />
              <Txt size={14} weight="semibold" tone="accent">Сгенерировать заново</Txt>
            </Pressable>
            <View style={{ flex: 1 }} />
            <IconButton icon={showPassword ? 'eyeOff' : 'eye'} soft={false} label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              onPress={() => setShowPassword((v) => !v)} />
          </View>
          <View style={[s.row, s.pad]}>
            <Txt size={14} style={{ flex: 1 }}>Длина: <Txt testID="gen-length" size={14} weight="semibold">{options.length}</Txt></Txt>
            <IconButton icon="minus" label="Короче" onPress={() => void generateWith(setLength(options, options.length - 1))} />
            <IconButton icon="plus" label="Длиннее" onPress={() => void generateWith(setLength(options, options.length + 1))} />
          </View>
          <Txt size={12} tone="muted" style={s.pad}>От {PASSWORD_LIMITS.minLength} до {PASSWORD_LIMITS.maxLength} символов</Txt>
          <View style={[s.tags, s.pad]}>
            {CHAR_SET_KEYS.map((k) => (
              <Chip key={k} label={CHAR_SET_LABELS[k]} active={options[k]} onCard accessibilityLabel={`Набор ${CHAR_SET_LABELS[k]}`}
                onPress={() => void generateWith(toggleSet(options, k))} />
            ))}
          </View>
        </Card>
        <Card>
          <Pressable accessibilityRole="button" accessibilityLabel={pathLabel(vault, form.folderId)} onPress={pickFolder} style={s.folderRow}>
            <Txt size={15} style={{ flex: 1 }}>Папка</Txt>
            <Txt size={15} tone="muted" numberOfLines={1} style={{ maxWidth: '60%' }}>{pathLabel(vault, form.folderId)}</Txt>
            <Icon name="chevron" color={t.muted} size={16} />
          </Pressable>
        </Card>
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  headerSide: { minWidth: 88, minHeight: 44, justifyContent: 'center' },
  sep: { height: 1 },
  pad: { paddingHorizontal: 14 },
  regen: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 10 },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
});
