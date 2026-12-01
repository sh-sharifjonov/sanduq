// Склейка биометрии и хранилища: прочитать ключ → открыть vault → затереть ключ. Без UI, чтобы тестировать отдельно.
import type { Biometric, BiometricSodium } from './biometric';
import type { AuthResult } from '../store/vaultStore';

export type BiometricUnlockOutcome = 'ok' | 'canceled' | 'off' | 'expired' | 'invalidated' | 'failed';

export const BIOMETRIC_PROMPT = 'Разблокировать Sanduq';

/** Тексты под кнопкой для исходов, о которых пользователю нужно сказать (отмена — молча). */
export const biometricOutcomeText: Partial<Record<BiometricUnlockOutcome, string>> = {
  expired: 'Прошло 7 дней без ввода мастер-пароля — введите его, затем включите биометрию заново.',
  invalidated: 'Биометрия изменилась — введите мастер-пароль. Быструю разблокировку можно включить заново в Настройках.',
  failed: 'Не удалось войти по биометрии — введите мастер-пароль.',
};

export async function unlockWithBiometric(
  bio: Pick<Biometric, 'unlock'>,
  unlockWithKey: (key: Uint8Array) => Promise<AuthResult>,
  sodium: () => Promise<Pick<BiometricSodium, 'memzero'>>,
): Promise<BiometricUnlockOutcome> {
  const r = await bio.unlock(BIOMETRIC_PROMPT);
  if (!r.ok) return r.reason;
  try {
    const res = await unlockWithKey(r.key);   // ключ затирается и внутри хранилища
    return res.ok ? 'ok' : 'failed';
  } finally {
    (await sodium()).memzero(r.key);
  }
}
