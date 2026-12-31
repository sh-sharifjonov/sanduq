import { useEffect } from 'react';
import { router } from 'expo-router';
import { autofill } from '../../src/autofill/autofill';
import { useVaultStore } from '../../src/store/vaultStore';
import { UnlockForm } from '../../src/ui/UnlockForm';

const toVault = () => router.replace('/vault');
const toRecover = () => router.push('/recover');
const toSelfCheck = () => router.push('/selfcheck');
const toVersions = () => router.push('/versions');
// Поверх открыто окно автозаполнения: запрос биометрии показывает оно, второй одновременный отменил бы первый.
const inForeground = () => !autofill.isFilling();

export default function Unlock() {
  // Хранилище открыли в окне автозаполнения (ADR 0014), пока этот экран ждал под ним.
  useEffect(() => useVaultStore.subscribe((s, was) => {
    if (s.vault !== null && was.vault === null && autofill.isFilling()) toVault();
  }), []);
  return <UnlockForm onUnlocked={toVault} autoPrompt={inForeground} onForgot={toRecover} onSelfCheck={toSelfCheck}
    onPickVersion={toVersions} />;
}
