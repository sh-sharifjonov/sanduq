// Настройки → безопасность: смена мастер-пароля и код восстановления (ADR 0008 §2, решения 1, 3). Любое действие —
// ротация vault key: подтверждается текущим мастер-паролем. Новый код показывается один раз (экран «Аварийный набор»).
import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore, type RecoveryChoice } from '../store/vaultStore';
import { useKit } from '../store/kitStore';
import { Body, Button, Card, Field, MasterPasswordField, StrengthMeter, Txt } from './components';
import { authErrorText } from './messages';
import { radius, useTheme } from './theme';
import { MIN_MASTER_PASSWORD_LENGTH } from '../services/passwordStrength';

export type RotateMode = 'changePassword' | 'createCode' | 'newCode' | 'removeCode';

export const RECOVERY_MISSING_TEXT = 'Код восстановления не создан: если забудете мастер-пароль, данные будет не вернуть.';
export const PURGE_LABEL = 'Удалить старые версии из Google Drive';
export const PURGE_HINT = 'Их можно открыть старым паролем; оставьте, если меняете пароль не из-за утечки и хотите иметь возможность откатиться.';

/** Галочка «Удалить старые версии» (ADR 0008, решение 6): по умолчанию включена. */
export function PurgeSwitch({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Txt size={14} style={{ flex: 1 }}>{PURGE_LABEL}</Txt>
        <Switch accessibilityLabel={PURGE_LABEL} value={value} onValueChange={onChange} disabled={disabled} />
      </View>
      <Txt size={13} tone="muted">{PURGE_HINT}</Txt>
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

/** `drive` — вход в Google выполнен: показать галочку удаления старых версий. */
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

  const open = (m: RotateMode) => { setMode(m); setCurrent(''); setNext(''); setConfirm(''); setCode(''); setNoCode(false); setPurge(true); setError(null); };
  const close = () => setMode(null);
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

  return (
    <>
      <Card style={{ padding: 16, gap: 12 }}>
        <Txt weight="semibold">Мастер-пароль и код восстановления</Txt>
        <Txt tone="muted" size={13}>{hasCode ? RECOVERY_PRESENT_TEXT : RECOVERY_MISSING_TEXT}</Txt>
        <Button title="Сменить мастер-пароль" secondary onPress={() => open('changePassword')} />
        {hasCode ? (
          <>
            <Button title="Новый код восстановления" secondary onPress={() => open('newCode')} />
            <Button title="Удалить код восстановления" secondary onPress={() => open('removeCode')} />
          </>
        ) : <Button title="Создать код восстановления" secondary onPress={() => open('createCode')} />}
      </Card>
      <Modal visible={mode !== null} transparent animationType="fade" onRequestClose={close}>
        <View style={[s.backdrop, { backgroundColor: t.scrim }]}>
          <View style={[s.dialog, { backgroundColor: t.sheet, borderColor: t.border }]}>
            <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
              <Txt weight="bold" size={18} accessibilityRole="header">{mode ? TITLES[mode] : ''}</Txt>
              {mode && HINTS[mode] ? <Txt size={14} tone="muted">{HINTS[mode]}</Txt> : null}
              <MasterPasswordField label="Текущий мастер-пароль" value={current} onChangeText={setCurrent} editable={!busy} textContentType="password" />
              {mode === 'changePassword' ? (
                <>
                  <MasterPasswordField label={`Новый мастер-пароль (не короче ${MIN_MASTER_PASSWORD_LENGTH} символов)`}
                    value={next} onChangeText={setNext} editable={!busy} textContentType="newPassword" />
                  <StrengthMeter password={next} />
                  <MasterPasswordField label="Повторите новый пароль" value={confirm} onChangeText={setConfirm} editable={!busy} textContentType="newPassword" />
                  {hasCode ? (askCode ? (
                    <>
                      <Field label="Код восстановления" value={code} onChangeText={setCode} autoCapitalize="characters" editable={!busy} />
                      <Button title="У меня его нет — выпустить новый" secondary compact onPress={() => setNoCode(true)} />
                    </>
                  ) : <Txt size={14} tone="muted">Будет выпущен новый код восстановления: покажем его после смены пароля.</Txt>) : null}
                </>
              ) : null}
              {drive ? <PurgeSwitch value={purge} onChange={setPurge} disabled={busy} /> : null}
              {error ? <Body danger>{error}</Body> : null}
              <Button title={mode === 'removeCode' ? 'Удалить' : 'Продолжить'} onPress={() => void submit()} busy={busy} disabled={!ready} />
              <Button title="Отмена" secondary onPress={close} disabled={busy} />
              {busy ? <Body muted>Идёт вычисление ключа, это может занять несколько секунд…</Body> : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 24 },
  dialog: { borderRadius: radius.sheet, borderWidth: StyleSheet.hairlineWidth, padding: 20, maxHeight: '90%' },
});
