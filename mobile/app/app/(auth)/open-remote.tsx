import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Button, MasterPasswordField, RoundButton, Screen, Title } from '../../src/ui/components';
import { Icon } from '../../src/ui/Icon';
import { authErrorText } from '../../src/ui/messages';
import { PICK_VERSION } from '../../src/ui/versionsText';
import { useTheme } from '../../src/ui/theme';

/** Первый запуск «локально нет, в Drive есть»: мастер-пароль → скачать → открыть → сохранить локально. */
export default function OpenRemote() {
  const t = useTheme();
  const busy = useVaultStore((s) => s.busy);
  const openFromDrive = useVaultStore((s) => s.openFromDrive);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);   // повреждён файл в Drive, а другой копии нет

  const submit = async () => {
    setError(null);
    const r = await openFromDrive(password);
    if (r.ok) { setPassword(''); router.replace('/vault'); return; }
    setError(authErrorText[r.error]);
    setBroken(r.error === 'corrupted' && await useVaultStore.getState().onlyInDrive());
  };

  return (
    <Screen>
      {/* С открытой клавиатурой содержимое выше экрана: прокрутка. */}
      <ScrollView contentContainerStyle={{ flexGrow: 1, gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <RoundButton icon="back" label="Назад" onPress={() => router.back()} disabled={busy} />
      <View style={[s.tile, { backgroundColor: t.accentSoft }]}>
        <Icon name="cloud" color={t.accentText} size={30} strokeWidth={2} />
      </View>
      <Title>Нашли хранилище на вашем Диске</Title>
      <Body muted>Откройте его мастер-паролем, который вы задали на другом устройстве.</Body>
      <MasterPasswordField label="Мастер-пароль" autoFocus value={password} onChangeText={setPassword}
        editable={!busy} onSubmitEditing={submit} textContentType="password" />
      {error && <Body danger>{error}</Body>}
      {broken && <Button title={PICK_VERSION} secondary disabled={busy} onPress={() => router.push('/versions')} />}
      <View style={{ flex: 1 }} />
      <Button title="Открыть это хранилище" onPress={submit} busy={busy} disabled={password.length === 0} />
      {busy && <Body muted>Загрузка и проверка пароля…</Body>}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  tile: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
