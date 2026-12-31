// Файл в Drive повреждён, а копии на устройстве нет: открыть одну из прошлых версий её мастер-паролем (SYNC.md).
import { ScrollView } from 'react-native';
import { router } from 'expo-router';
import { useVaultStore } from '../../src/store/vaultStore';
import { Body, Screen, ScreenHeader, useScrollPad } from '../../src/ui/components';
import { authErrorText } from '../../src/ui/messages';
import { VersionPicker } from '../../src/ui/Versions';
import { DRIVE_CORRUPTED, VERSIONS_TITLE } from '../../src/ui/versionsText';

export default function Versions() {
  const scrollPad = useScrollPad();
  return (
    <Screen bleed>
      <ScreenHeader title={VERSIONS_TITLE} onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: scrollPad }} keyboardShouldPersistTaps="handled">
        <Body muted>{DRIVE_CORRUPTED}</Body>
        <VersionPicker onOpened={async ({ vault, version }) => {
          const r = await useVaultStore.getState().adoptVersion(version, vault);
          if (r.ok) { router.replace('/vault'); return null; }
          vault.lock();
          return authErrorText[r.error];
        }} />
      </ScrollView>
    </Screen>
  );
}
