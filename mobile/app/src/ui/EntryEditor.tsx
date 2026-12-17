import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel } from '../services/vaultView';
import {
  canSave, emptyForm, formFromEntry, isDirty, toDraft, totpError, type EntryForm,
} from '../services/entryForm';
import { PASSWORD_LIMITS, type PasswordOptions } from '../../../../packages/core/src/sanduq';
import { getSodium } from '../services/sodium';
import {
  CHAR_SET_KEYS, CHAR_SET_LABELS, initialOptions, regenerate, setLength, toggleSet,
} from '../services/generatorModel';
import { Tap, Body, Button, Field, Group, Screen, ScreenHeader, StrengthMeter, Txt } from './components';
import { Icon } from './Icon';
import { IconButton, confirmDialog } from './widgets';
import { monoFamily, radius, useTheme } from './theme';

interface BeforeRemoveEvent { preventDefault(): void; data: { action: unknown } }
interface GuardedNavigation {
  addListener(type: 'beforeRemove', cb: (e: BeforeRemoveEvent) => void): () => void;
  dispatch(action: unknown): void;
}

/** Создание (id нет; folder — папка по умолчанию) и правка записи. По дизайну 3.0 (экран 03): поля сверху, тёмная карточка пароля с генератором внутри, TOTP, папка, заметки. */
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
  const [showPassword, setShowPassword] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [options, setOptions] = useState<PasswordOptions>(initialOptions);   // 20 символов, все наборы
  const typedOwn = useRef(false);   // пользователь сам правил пароль — автогенерация не должна его затирать
  const leaving = useRef(false);   // сохранили/удалили/подтвердили выход — предупреждение не нужно

  const dirty = initial.current !== null && isDirty(form, initial.current);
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

  const save = async () => {
    if (!canSave(form) || saving) return;
    setSaving(true);
    setError(null);
    const draft = toDraft(form);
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

  return (
    <Screen>
      <ScreenHeader title={existing ? 'Правка' : 'Новая запись'} onBack={cancel} backIcon="close" backLabel="Отмена"
        right={<Button title="Сохранить" compact busy={saving} disabled={!canSave(form) || saving} onPress={() => void save()} />} />
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Group>
          <Field bare label="Название *" value={form.title} onChangeText={(v) => set('title', v)} autoCapitalize="sentences" />
          <Field bare label="Логин" value={form.username} onChangeText={(v) => set('username', v)} autoCapitalize="none" />
          <Field bare label="Сайт" value={form.url} onChangeText={(v) => set('url', v)} keyboardType="url" autoCapitalize="none" />
        </Group>
        <View style={[s.hero, { backgroundColor: t.hero }]}>
          <Txt size={14} weight="medium" style={{ color: t.heroMute }}>Пароль</Txt>
          <TextInput
            accessibilityLabel="Пароль"
            value={form.password}
            onChangeText={(v) => { typedOwn.current = true; set('password', v); }}
            secureTextEntry={!showPassword}
            autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            placeholderTextColor={t.heroMute} selectionColor={t.accent}
            style={[s.heroInput, { color: t.onHero }]} />
          <StrengthMeter password={form.password} onHero />
          <View style={s.row}>
            <Tap accessibilityRole="button" accessibilityLabel="Сгенерировать заново" onPress={() => void generateWith(options)}
              style={[s.regen, { backgroundColor: t.accentSoft }]}>
              <Icon name="refresh" color={t.accentText} size={15} strokeWidth={2.2} />
              <Txt size={14} weight="semibold" tone="accent">Сгенерировать заново</Txt>
            </Tap>
            <View style={{ flex: 1 }} />
            <IconButton icon={showPassword ? 'eyeOff' : 'eye'} label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              onPress={() => setShowPassword((v) => !v)} />
          </View>
          <View style={s.row}>
            <Txt size={14} style={{ flex: 1, color: t.heroMute }}>Длина: <Txt testID="gen-length" size={14} weight="semibold" style={{ color: t.onHero }}>{options.length}</Txt></Txt>
            <IconButton icon="minus" label="Короче" onPress={() => void generateWith(setLength(options, options.length - 1))} />
            <IconButton icon="plus" label="Длиннее" onPress={() => void generateWith(setLength(options, options.length + 1))} />
          </View>
          <Txt size={12} style={{ color: t.heroMute }}>От {PASSWORD_LIMITS.minLength} до {PASSWORD_LIMITS.maxLength} символов</Txt>
          <View style={s.chips}>
            {CHAR_SET_KEYS.map((k) => (
              <Tap key={k} accessibilityRole="button" accessibilityState={{ selected: options[k] }}
                accessibilityLabel={`Набор ${CHAR_SET_LABELS[k]}`}
                onPress={() => void generateWith(toggleSet(options, k))}
                style={[s.opt, options[k] ? { backgroundColor: t.accent } : { borderWidth: 1, borderColor: t.heroMute }]}>
                <Txt size={14} weight="bold" style={{ color: options[k] ? t.onAccent : t.heroMute }}>{CHAR_SET_LABELS[k]}</Txt>
              </Tap>
            ))}
          </View>
        </View>
        <Group>
          <View style={s.totpRow}>
            <View style={{ flex: 1 }}>
              <Field bare label="Одноразовый код (TOTP)" value={form.totp} onChangeText={(v) => set('totp', v)}
                placeholder="Секрет или ссылка otpauth://" secureTextEntry={!showTotp} autoCapitalize="none" autoCorrect={false}
                style={{ fontFamily: monoFamily }} />
            </View>
            <IconButton icon={showTotp ? 'eyeOff' : 'eye'} label={showTotp ? 'Скрыть секрет TOTP' : 'Показать секрет TOTP'}
              onPress={() => setShowTotp((v) => !v)} />
          </View>
        </Group>
        {totpError(form) ? <Body danger>{totpError(form)}</Body> : null}
        <Group>
          <Tap accessibilityRole="button" accessibilityLabel={pathLabel(vault, form.folderId)} onPress={pickFolder} style={s.folderRow}>
            <Txt size={15} style={{ flex: 1 }}>Папка</Txt>
            <Txt size={15} tone="muted" numberOfLines={1} style={{ maxWidth: '60%' }}>{pathLabel(vault, form.folderId)}</Txt>
            <Icon name="chevron" color={t.muted} size={16} />
          </Tap>
        </Group>
        <Group>
          <Field bare label="Заметки" value={form.notes} onChangeText={(v) => set('notes', v)} multiline
            autoCapitalize="sentences" style={{ minHeight: 88, textAlignVertical: 'top' }} />
        </Group>
        {error ? <Body danger>{error}</Body> : null}
        {existing ? <Button title="Удалить запись" danger="soft" icon="trash" onPress={remove} /> : null}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: radius.button, padding: 18, gap: 12 },
  heroInput: { fontFamily: monoFamily, fontSize: 20, paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  regen: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 16, borderRadius: radius.pill },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  opt: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  totpRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16 },
});
