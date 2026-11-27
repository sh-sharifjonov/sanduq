import { useState } from 'react';
import { router } from 'expo-router';
import { getSodium } from '../src/services/sodium';
import { runSelfCheck, type SelfCheckResult } from '../src/dev/selfCheck';
import { Body, Button, Screen, Title } from '../src/ui/components';

// Скрытый экран (долгое нажатие на «Sanduq»): вектор от C# + замер Argon2id на устройстве.
export default function SelfCheck() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SelfCheckResult | null>(null);

  const run = async () => {
    setBusy(true); setResult(null);
    await new Promise((r) => setTimeout(r, 50));   // дать отрисоваться индикатору (Argon2 синхронный)
    try { setResult(runSelfCheck(await getSodium())); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Самопроверка</Title>
      <Body muted>Открывает встроенный файл vault-from-csharp.json паролем из expected и замеряет Argon2id.</Body>
      <Button title="Запустить" onPress={run} busy={busy} />
      {result && (
        <>
          <Body danger={!result.ok}>{result.ok ? 'OK' : 'FAIL'} — {result.detail}</Body>
          <Body>Argon2id: {result.argonMs} мс (ops={result.kdf.ops}, mem={result.kdf.mem / 1048576} MiB)</Body>
        </>
      )}
      <Button title="Назад" secondary onPress={() => router.back()} />
    </Screen>
  );
}
