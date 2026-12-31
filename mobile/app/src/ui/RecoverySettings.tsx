// Настройки → безопасность: смена мастер-пароля и код восстановления (ADR 0008 §2, решения 1, 3). Любое действие —
// ротация vault key: подтверждается текущим мастер-паролем. Новый код показывается один раз (экран «Аварийный набор»).
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore, type RecoveryChoice } from '../store/vaultStore';
import { useKit } from '../store/kitStore';
import { Body, Button, Field, Group, MasterPasswordField, Row, Screen, ScreenHeader, SectionLabel, StrengthMeter, Tap, Toggle, Txt, useScrollPad } from './components';
import { Sheet } from './Sheet';
import { PageFrame } from './motion';
import { Icon } from './Icon';
import { authErrorText } from './messages';
import { monoFamily, radius, useTheme } from './theme';
import { MIN_MASTER_PASSWORD_LENGTH, MIN_PASSWORD_HINT } from '../services/passwordStrength';

export type RotateMode = 'changePassword' | 'createCode' | 'newCode' | 'removeCode';

export const RECOVERY_MISSING_TEXT = 'Код восстановления не создан: если забудете мастер-пароль, данные будет не вернуть.';
export const PURGE_LABEL = 'Удалить старые версии из Google Drive';
export const PURGE_HINT = 'Их можно открыть старым паролем; оставьте, если меняете пароль не из-за утечки и хотите иметь возможность откатиться.';

/** Галочка «Удалить старые версии» (ADR 0008, решение 6): по умолчанию включена. Блок на фоне `sunken` — и на листе, и на странице. */
export function PurgeSwitch({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={[s.box, { backgroundColor: t.sunken }]}>
      <View style={s.boxRow}>
        <Txt weight="semibold" size={15} style={{ flex: 1 }}>{PURGE_LABEL}</Txt>
        <Toggle accessibilityLabel={PURGE_LABEL} value={value} onValueChange={onChange} disabled={disabled} />
      </View>
      <Txt size={13} tone="muted">{PURGE_HINT}</Txt>
    </View>
  );
}

/** Строка-радио 3.0 (макеты 23, 26): кружок слева, заголовок и подпись. Для скринридера — checked и selected. */
export function RadioRow({ title, hint, checked, onPress, accessibilityLabel }:
  { title: string; hint?: string; checked: boolean; onPress: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <Tap accessibilityRole="radio" accessibilityLabel={accessibilityLabel ?? title} accessibilityState={{ checked, selected: checked }}
      onPress={onPress} style={s.radio}>
      <View style={[s.dot, { borderColor: checked ? t.accentText : t.borderStrong }]}>
        {checked ? <View style={[s.dotOn, { backgroundColor: t.accentText }]} /> : null}
      </View>
      <View style={s.radioText}>
        <Txt weight="semibold" size={15}>{title}</Txt>
        {hint ? <Txt size={13} tone="muted">{hint}</Txt> : null}
      </View>
    </Tap>
  );
}

/** Заголовок листа 3.0: надпись капсом (раздел), крупный заголовок, пояснение. Крестик даёт сам `Sheet`. */
/** Заголовок листа: подпись раздела стоит в шапке листа (`Sheet title`), рядом с крестиком (макеты 26, 28). */
export function DialogHead({ title, text }: { title: string; text?: string }) {
  return (
    <View style={s.head}>
      <Txt weight="bold" size={22} accessibilityRole="header">{title}</Txt>
      {text ? <Txt size={14} tone="muted">{text}</Txt> : null}
    </View>
  );
}

export const RECOVERY_PRESENT_TEXT = 'Код восстановления создан. Показать его снова нельзя — только выпустить новый.';
const TITLES: Record<RotateMode, string> = {
  changePassword: 'Смена мастер-пароля', createCode: 'Создать код восстановления',
  newCode: 'Новый код восстановления', removeCode: 'Удалить код восстановления',
};
const HINTS: Partial<Record<RotateMode, string>> = {
  newCode: 'Прежний код перестанет работать. Бумагу со старым кодом уничтожьте.',
  removeCode: 'Без кода забытый мастер-пароль восстановить нельзя.',
};

/** `drive` — вход в Google выполнен: показать галочку удаления старых версий. Смена пароля — страница, остальное — лист. */
export function RecoverySettings({ drive = false }: { drive?: boolean }) {
  const t = useTheme();
  const vault = useVaultStore((s) => s.vault);
  useVaultStore((s) => s.rev);   // vault меняется на месте
  const hasCode = !!vault && !vault.isLocked && vault.hasRecoveryCode;
  const busy = useVaultStore((s) => s.busy);
  const [mode, setMode] = useState<RotateMode | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [noCode, setNoCode] = useState(false);
  const [purge, setPurge] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const scrollPad = useScrollPad();
  const open = (m: RotateMode) => { setMode(m); setCurrent(''); setNext(''); setConfirm(''); setCode(''); setNoCode(false); setPurge(true); setError(null); };
  const close = () => setMode(null);
  // Пока вычисляется ключ, лист и страницу не закрыть: операция всё равно продолжится.
  const dismiss = () => { if (!useVaultStore.getState().busy) close(); };
  const askCode = mode === 'changePassword' && hasCode && !noCode;

  const submit = async () => {
    if (!mode) return;
    setError(null);
    const recovery: RecoveryChoice =
      mode === 'createCode' || mode === 'newCode' ? { mode: 'new' }
      : mode === 'removeCode' ? { mode: 'none' }
      : hasCode ? (noCode ? { mode: 'new' } : { mode: 'keep', code }) : { mode: 'none' };
    const r = await useVaultStore.getState().rotate({
      currentPassword: current, recovery, purge,
      ...(mode === 'changePassword' ? { newPassword: next, confirm } : {}),
    });
    if (!r.ok) { setError(authErrorText[r.error]); return; }
    setCurrent(''); setNext(''); setConfirm(''); setCode('');   // при ошибке поля остаются: не перепечатывать всё заново
    close();
    if (r.recoveryCode) { useKit.getState().show(r.recoveryCode, 'back'); router.push('/vault/kit'); }
  };
  const ready = current.length > 0 && (mode !== 'changePassword' || (next.length > 0 && confirm.length > 0))
    && (!askCode || code.trim().length > 0);
  const chevron = <Icon name="chevron" color={t.muted} size={16} />;
  const dialogMode = mode && mode !== 'changePassword' ? mode : null;

  return (
    <>
      <SectionLabel>Мастер-пароль и код</SectionLabel>
      <Group inset={68}>
        <Row icon="key" title="Сменить мастер-пароль" onPress={() => open('changePassword')} right={chevron} />
        {hasCode ? (
          <Row icon="shield" title="Новый код восстановления" onPress={() => open('newCode')} right={chevron} />
        ) : (
          <Row icon="shield" title="Создать код восстановления" onPress={() => open('createCode')} right={chevron} />
        )}
        {hasCode ? (
          <Tap accessibilityRole="button" accessibilityLabel="Удалить код восстановления" onPress={() => open('removeCode')} style={s.removeRow}>
            <Txt weight="bold" size={16} tone="danger">Удалить код восстановления</Txt>
          </Tap>
        ) : null}
      </Group>
      <Txt size={13} tone="muted" style={s.footnote}>{hasCode ? RECOVERY_PRESENT_TEXT : RECOVERY_MISSING_TEXT}</Txt>

      <Sheet visible={dialogMode !== null} onClose={dismiss} title="Мастер-пароль">
        {dialogMode ? (
          <>
            <DialogHead title={TITLES[dialogMode]} />
            {HINTS[dialogMode] ? (
              <View style={[s.note, { backgroundColor: dialogMode === 'removeCode' ? t.dangerSoft : t.sunken }]}>
                <Txt weight="semibold" size={14} tone={dialogMode === 'removeCode' ? 'danger' : 'text'}>{HINTS[dialogMode]}</Txt>
              </View>
            ) : null}
            <MasterPasswordField label="Текущий мастер-пароль" value={current} onChangeText={setCurrent} editable={!busy} textContentType="password" />
            {drive ? <PurgeSwitch value={purge} onChange={setPurge} disabled={busy} /> : null}
            {error ? <Body danger>{error}</Body> : null}
            <View style={s.actions}>
              <View style={s.flex}><Button title="Отмена" secondary onPress={close} disabled={busy} /></View>
              <View style={s.flex}>
                <Button title={dialogMode === 'removeCode' ? 'Удалить' : 'Создать'} danger={dialogMode === 'removeCode' ? 'solid' : undefined}
                  onPress={() => void submit()} busy={busy} disabled={!ready} />
              </View>
            </View>
            {busy ? <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body> : null}
          </>
        ) : null}
      </Sheet>

      <PageFrame visible={mode === 'changePassword'} onBack={dismiss} background={t.bg}>
        {/* Содержимое рисуется и пока страница уезжает: фрейм сам размонтирует его после анимации. */}
          <Screen bleed>
            <ScreenHeader title="Мастер-пароль" onBack={dismiss} />
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingBottom: scrollPad }]} keyboardShouldPersistTaps="handled">
              <MasterPasswordField label="Текущий мастер-пароль" value={current} onChangeText={setCurrent} editable={!busy} textContentType="password" />
              <MasterPasswordField label={`Новый мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`}
                placeholder="Новый мастер-пароль" value={next} onChangeText={setNext} editable={!busy} textContentType="newPassword" />
              <StrengthMeter password={next} hint={MIN_PASSWORD_HINT} />
              <MasterPasswordField label="Повторите новый пароль" value={confirm} onChangeText={setConfirm} editable={!busy} textContentType="newPassword" />
              {hasCode ? (
                <>
                  <SectionLabel>Код восстановления</SectionLabel>
                  <Group>
                    <RadioRow title="У меня есть код" hint="Код останется прежним." checked={!noCode} onPress={() => setNoCode(false)} />
                    <RadioRow title="Его нет — выпустить новый" hint="Прежний перестанет работать." checked={noCode} onPress={() => setNoCode(true)} />
                  </Group>
                  {askCode ? (
                    <Field label="Код восстановления" value={code} onChangeText={setCode} autoCapitalize="characters" editable={!busy}
                      style={{ fontFamily: monoFamily }} />
                  ) : <Txt size={14} tone="muted">Будет выпущен новый код восстановления: покажем его после смены пароля.</Txt>}
                </>
              ) : null}
              {drive ? <PurgeSwitch value={purge} onChange={setPurge} disabled={busy} /> : null}
              {error ? <Body danger>{error}</Body> : null}
              <Button title="Сменить пароль" onPress={() => void submit()} busy={busy} disabled={!ready} />
              {busy ? <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body> : null}
            </ScrollView>
          </Screen>
      </PageFrame>
    </>
  );
}

const s = StyleSheet.create({
  box: { borderRadius: radius.card, padding: 14, gap: 8 },
  boxRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  note: { borderRadius: 20, padding: 14 },
  radio: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  radioText: { flex: 1, gap: 3 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dotOn: { width: 10, height: 10, borderRadius: 5 },
  head: { gap: 6 },
  footnote: { paddingHorizontal: 6 },
  removeRow: { minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  page: { gap: 12 },
});
