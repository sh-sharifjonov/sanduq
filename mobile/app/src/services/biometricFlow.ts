// Склейка биометрии и хранилища: прочитать {kid, key} → открыть vault → затереть ключ. Без UI, чтобы тестировать отдельно.
import type { Biometric, BiometricSodium } from './biometric';
import type { AuthResult } from '../store/vaultStore';
import type { Vault } from '../../../../packages/core/src/sanduq';

export type BiometricUnlockOutcome = 'ok' | 'canceled' | 'off' | 'expired' | 'invalidated' | 'failed' | 'rotated';

export const BIOMETRIC_PROMPT = 'Разблокировать Sanduq';

/** Тексты под кнопкой для исходов, о которых пользователю нужно сказать (отмена — молча). */
export const biometricOutcomeText: Partial<Record<BiometricUnlockOutcome, string>> = {
  expired: 'Прошло 7 дней без ввода мастер-пароля — введите его, затем включите биометрию заново.',
  invalidated: 'Биометрия изменилась — введите мастер-пароль. Быструю разблокировку можно включить заново в Настройках.',
  failed: 'Не удалось войти по биометрии — введите мастер-пароль.',
  rotated: 'Мастер-пароль или код восстановления меняли на другом устройстве — введите мастер-пароль. Быструю разблокировку можно включить заново в Настройках.',
};

export async function unlockWithBiometric(
  bio: Pick<Biometric, 'unlock' | 'disable'>,
  unlockWithKey: (key: Uint8Array, keyId: string) => Promise<AuthResult>,
  sodium: () => Promise<Pick<BiometricSodium, 'memzero'>>,
): Promise<BiometricUnlockOutcome> {
  const r = await bio.unlock(BIOMETRIC_PROMPT);
  if (!r.ok) return r.reason;
  try {
    const res = await unlockWithKey(r.key, r.keyId);   // ключ затирается и внутри хранилища
    if (res.ok) return 'ok';
    // Ключ устарел (ротация) или файл v1: копию на устройстве удаляем, дальше — мастер-пароль (ADR 0008 §3).
    if (res.error === 'keyRotated') { await bio.disable(); return 'rotated'; }
    return 'failed';
  } finally {
    (await sodium()).memzero(r.key);
  }
}

/** Ротация в этой сессии: заменить сохранённый ключ текущим (если биометрия включена). Копии ключа затираются. */
export async function refreshBiometricKey(
  bio: Pick<Biometric, 'replaceKey'>,
  vault: Pick<Vault, 'exportVaultKey' | 'keyId' | 'isLocked'>,
  sodium: () => Promise<Pick<BiometricSodium, 'memzero'>>,
): Promise<void> {
  if (vault.isLocked) return;
  const key = vault.exportVaultKey();
  try { await bio.replaceKey(key, vault.keyId); } finally { (await sodium()).memzero(key); }
}
