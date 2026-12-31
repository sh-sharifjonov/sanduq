import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useVaultStore } from '../store/vaultStore';
import { useUiStore } from '../store/uiStore';
import { pathLabel } from '../services/vaultView';
import { backupCodesText } from '../../../../packages/core/src/backupCodes';
import {
  canSave, emptyForm, formCodes, formFromEntry, isDirty, toDraft, totpError, type EntryForm,
} from '../services/entryForm';
import { PASSPHRASE_SEPARATORS, generatorEntropyBits, type GeneratorOptions } from '../../../../packages/core/src/passphrase';
import { secretClipboard, COPIED_TEXT } from '../services/clipboard';
import { getSodium } from '../services/sodium';
import {
  CHAR_SET_KEYS, CHAR_SET_LABELS, KIND_LABELS, SEPARATOR_LABELS, SEPARATOR_NAMES, generateFor, initialGenerator, setLength, setWords, toggleSet,
} from '../services/generatorModel';
import { Tap, Body, Button, Field, Group, Screen, ScreenHeader, StrengthMeter, Txt, useScrollPad } from './components';
import { Icon, type IconName } from './Icon';
import { IconButton, Toast, confirmDialog, useToast } from './widgets';
import { useBack } from './motion';
import { monoFamily, radius, useTheme } from './theme';
import { TextField } from './TextField';

/** Круглая кнопка на тёмной карточке пароля (−, +, «глаз»): цвета карточки в обеих темах. */
function HeroButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={[s.heroBtn, { backgroundColor: t.heroFill }]}>
      <Icon name={icon} color={t.onHero} size={16} strokeWidth={2.4} />
    </Tap>
  );
}

/** Чип настройки генератора на тёмной карточке: выбранный — мятный. */
function OptionChip({ text, label, selected, onPress }: { text: string; label: string; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress}
      style={[s.opt, { backgroundColor: selected ? t.accent : t.heroFill }]}>
      <Txt size={14} weight="bold" style={{ color: selected ? t.onAccent : t.heroMute }}>{text}</Txt>
    </Tap>
  );
}

/**
 * Создание (id нет; folder — папка по умолчанию) и правка записи — страница-слой снизу (VaultLayers). По дизайну 3.0 (экран 03):
 * поля сверху, тёмная карточка пароля с генератором внутри, TOTP, папка, заметки.
 */
export function EntryEditor({ id, folder }: { id?: string; folder?: string }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);
  const existing = id ? vault?.find(id) : undefined;
  const initial = useRef<EntryForm | null>(null);
  if (initial.current === null && vault) {
    const f = existing ? formFromEntry(existing) : emptyForm(vault.resolve().isLive(folder ?? '') ? folder ?? '' : '');
    initial.current = f;
  }
  const [form, setForm] = useState<EntryForm>(() => initial.current ?? emptyForm());
  const [showPassword, setShowPassword] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [showCodes, setShowCodes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [options, setOptions] = useState<GeneratorOptions>(initialGenerator);   // пароль: 20 символов, все наборы
  const [generated, setGenerated] = useState('');   // последний результат генератора: его биты верны, пока он в поле
  const typedOwn = useRef(false);   // пользователь сам правил пароль — автогенерация не должна его затирать
  const leaving = useRef(false);   // сохранили/удалили/подтвердили выход — предупреждение не нужно
  const [toast, showToast] = useToast();
  const scrollPad = useScrollPad(24);

  const dirty = initial.current !== null && isDirty(form, initial.current);
  const close = () => { leaving.current = true; useUiStore.getState().closeEditor(); };
  // «×» и системная «Назад»: с правками — подтверждение.
  const cancel = () => {
    if (leaving.current || !dirty) { close(); return; }
    confirmDialog('Выйти без сохранения?', 'Несохранённые изменения будут потеряны.', 'Выйти', close);
  };
  useBack(true, cancel);

  // Создание: пароль генерируется сразу (существующий CSPRNG ядра). Он же — «исходное» значение формы,
  // чтобы автогенерация сама по себе не считалась несохранёнными правками.
  const creating = !id;
  useEffect(() => {
    if (!creating) return;
    let cancelled = false;
    void getSodium().then((sodium) => {
      if (cancelled || typedOwn.current) return;
      const pw = generateFor(sodium, initialGenerator());
      if (initial.current) initial.current = { ...initial.current, password: pw };
      setForm((f) => (typedOwn.current || f.password ? f : { ...f, password: pw }));
    });
    return () => { cancelled = true; };
  }, [creating]);

  if (!vault || (id && !existing)) {
    // Запись удалили на другом устройстве: без крестика с этой страницы (iOS) было бы не уйти.
    return (
      <Screen>
        <ScreenHeader title="Правка" onBack={close} backIcon="close" backLabel="Закрыть" />
        <Body muted>Запись не найдена.</Body>
      </Screen>
    );
  }

  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const codes = formCodes(form);

  const save = async () => {
    if (!canSave(form) || saving) return;
    setSaving(true);
    setError(null);
    const draft = toDraft(form);
    const r = existing
      ? await useVaultStore.getState().updateEntry({ ...existing, ...draft })
      : await useVaultStore.getState().addEntry(draft);
    setSaving(false);
    if (r.ok) close(); else setError(r.message);
  };

  const remove = () => confirmDialog(
    `Удалить «${existing?.title ?? ''}»?`, 'Это действие синхронизируется на все устройства.', 'Удалить',
    async () => {
      const r = await useVaultStore.getState().deleteEntry(existing!.id);
      if (r.ok) { close(); useUiStore.getState().closeEntry(); } else setError(r.message);
    });

  const pickFolder = () => {
    useUiStore.getState().requestFolderPick({ selected: form.folderId, onPick: (fid) => set('folderId', fid) });
  };
  const generateWith = async (o: GeneratorOptions) => {
    setOptions(o);
    typedOwn.current = false;
    const value = generateFor(await getSodium(), o);
    setGenerated(value);
    set('password', value);
  };
  const { password, passphrase } = options;
  const isPhrase = options.kind === 'passphrase';
  const withPassword = (o: typeof password) => void generateWith({ ...options, password: o });
  const withPhrase = (o: typeof passphrase) => void generateWith({ ...options, passphrase: o });

  return (
    <Screen bleed>
      <ScreenHeader title={existing ? 'Правка' : 'Новая запись'} onBack={cancel} backIcon="close" backLabel="Отмена"
        right={<Button title="Сохранить" compact busy={saving} disabled={!canSave(form) || saving} onPress={() => void save()} />} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: scrollPad }} keyboardShouldPersistTaps="handled">
        <Group>
          <Field bare label="Название *" value={form.title} onChangeText={(v) => set('title', v)} autoCapitalize="sentences" />
          <Field bare label="Логин" value={form.username} onChangeText={(v) => set('username', v)} autoCapitalize="none" />
          <Field bare label="Сайт" value={form.url} onChangeText={(v) => set('url', v)} keyboardType="url" autoCapitalize="none" />
        </Group>
        <View style={[s.hero, { backgroundColor: t.hero, backgroundImage: t.heroImage }]}>
          <View style={s.row}>
            <Txt size={14} weight="medium" style={{ flex: 1, color: t.heroMute }}>Пароль</Txt>
            <HeroButton icon={showPassword ? 'eyeOff' : 'eye'} label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              onPress={() => setShowPassword((v) => !v)} />
          </View>
          <TextField
            accessibilityLabel="Пароль"
            value={form.password}
            onChangeText={(v) => { typedOwn.current = true; set('password', v); }}
            secureTextEntry={!showPassword}
            autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
            placeholderTextColor={t.heroMute} selectionColor={t.accent}
            style={[s.heroInput, { color: t.onHero }]} />
          <StrengthMeter password={form.password} onHero
            bits={isPhrase && form.password !== '' && form.password === generated ? generatorEntropyBits(options) : undefined} />
          <View style={s.chips}>
            {(['password', 'passphrase'] as const).map((kind) => (
              <OptionChip key={kind} text={KIND_LABELS[kind]} label={`Вид: ${KIND_LABELS[kind]}`} selected={options.kind === kind}
                onPress={() => { if (options.kind !== kind) void generateWith({ ...options, kind }); }} />
            ))}
          </View>
          {isPhrase ? (
            <>
              <View style={s.row}>
                <Txt size={14} style={{ flex: 1, color: t.heroMute }}>Слова</Txt>
                <HeroButton icon="minus" label="Меньше слов" onPress={() => withPhrase(setWords(passphrase, passphrase.words - 1))} />
                <Txt testID="gen-words" size={20} weight="bold" style={[s.len, { color: t.onHero }]}>{passphrase.words}</Txt>
                <HeroButton icon="plus" label="Больше слов" onPress={() => withPhrase(setWords(passphrase, passphrase.words + 1))} />
              </View>
              <Txt size={14} style={{ color: t.heroMute }}>Разделитель</Txt>
              <View style={s.chips}>
                {PASSPHRASE_SEPARATORS.map((sep) => (
                  <OptionChip key={sep} text={SEPARATOR_LABELS[sep]} label={SEPARATOR_NAMES[sep]} selected={passphrase.separator === sep}
                    onPress={() => withPhrase({ ...passphrase, separator: sep })} />
                ))}
              </View>
              <View style={s.chips}>
                <OptionChip text="С заглавной" label="Слова с заглавной буквы" selected={passphrase.capitalize}
                  onPress={() => withPhrase({ ...passphrase, capitalize: !passphrase.capitalize })} />
                <OptionChip text="Цифра" label="Добавить цифру" selected={passphrase.digit}
                  onPress={() => withPhrase({ ...passphrase, digit: !passphrase.digit })} />
              </View>
            </>
          ) : (
            <>
              <View style={s.row}>
                <Txt size={14} style={{ flex: 1, color: t.heroMute }}>Длина</Txt>
                <HeroButton icon="minus" label="Короче" onPress={() => withPassword(setLength(password, password.length - 1))} />
                <Txt testID="gen-length" size={20} weight="bold" style={[s.len, { color: t.onHero }]}>{password.length}</Txt>
                <HeroButton icon="plus" label="Длиннее" onPress={() => withPassword(setLength(password, password.length + 1))} />
              </View>
              <View style={s.chips}>
                {CHAR_SET_KEYS.map((k) => (
                  <OptionChip key={k} text={CHAR_SET_LABELS[k]} label={`Набор ${CHAR_SET_LABELS[k]}`} selected={password[k]}
                    onPress={() => withPassword(toggleSet(password, k))} />
                ))}
              </View>
            </>
          )}
          <View style={s.row}>
            <Tap accessibilityRole="button" accessibilityLabel="Сгенерировать заново" onPress={() => void generateWith(options)}
              style={[s.heroAction, { backgroundColor: t.heroFill }]}>
              <Icon name="refresh" color={t.onHero} size={16} strokeWidth={2.4} />
              <Txt size={15} weight="bold" style={{ color: t.onHero }}>Новый</Txt>
            </Tap>
            <Tap accessibilityRole="button" accessibilityLabel="Скопировать пароль" disabled={!form.password}
              onPress={() => { void secretClipboard.copy(form.password); showToast(COPIED_TEXT); }}
              style={[s.heroAction, { backgroundColor: t.accent, opacity: form.password ? 1 : 0.5 }]}>
              <Icon name="copy" color={t.onAccent} size={16} strokeWidth={2.4} />
              <Txt size={15} weight="bold" numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, color: t.onAccent }}>Скопировать</Txt>
            </Tap>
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
          {form.codesOrig.length > 0 && !showCodes ? (
            // Многострочное поле нельзя скрыть точками (secureTextEntry): сохранённые коды открывает «глаз».
            <View style={s.codesHidden}>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt size={12} tone="muted">Коды восстановления</Txt>
                <Txt size={15} weight="semibold">{`•••••••• · ${codes.length}`}</Txt>
              </View>
              <IconButton icon="eye" label="Показать коды восстановления" onPress={() => setShowCodes(true)} />
            </View>
          ) : (
            <Field bare label="Коды восстановления" value={form.codes} onChangeText={(v) => set('codes', v)}
              onBlur={() => set('codes', backupCodesText(codes))} placeholder="Вставьте список целиком" multiline
              style={{ fontFamily: monoFamily, minHeight: 44, textAlignVertical: 'top' }} />
          )}
        </Group>
        {codes.length > 0 && form.codesOrig.length === 0 ? (
          <Body muted>{`Кодов: ${codes.length}. Обновите Sanduq на всех устройствах: старые версии не откроют хранилище с кодами восстановления.`}</Body>
        ) : null}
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
      <Toast text={toast} />
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: radius.button, padding: 18, gap: 12 },
  heroInput: { fontFamily: monoFamily, fontSize: 20, paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  heroAction: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, paddingHorizontal: 6, borderRadius: radius.pill },
  len: { minWidth: 34, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  opt: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  totpRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  codesHidden: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingLeft: 16, paddingRight: 6 },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16 },
});
