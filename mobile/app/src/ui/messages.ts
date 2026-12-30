import type { AuthError } from '../store/vaultStore';
import { MIN_MASTER_PASSWORD_LENGTH } from '../services/passwordStrength';

// Тексты — UI.md §4. Для неверного пароля без уточнений.
export const authErrorText: Record<AuthError, string> = {
  tooShort: `Мастер-пароль должен быть не короче ${MIN_MASTER_PASSWORD_LENGTH} символов.`,
  mismatch: 'Пароли не совпадают.',
  notConfirmed: 'Подтвердите, что понимаете: пароль нельзя восстановить.',
  wrongPassword: 'Неверный мастер-пароль.',
  corrupted: 'Файл хранилища повреждён или имеет неподдерживаемый формат.',
  noVault: 'Хранилище не найдено.',
  alreadyExists: 'Хранилище уже существует.',
  busy: 'Подождите, идёт проверка пароля.',
  failed: 'Не удалось выполнить операцию.',
  noRemote: 'В Google Drive хранилища нет.',
  driveOffline: 'Нет связи с Google Drive — база хранится только в Drive. Включите «Хранить копию на устройстве», чтобы открывать без сети.',
  network: 'Не удалось связаться с Google Drive. Проверьте сеть и вход в Google.',
  keyRotated: 'Мастер-пароль или код восстановления меняли на другом устройстве — введите мастер-пароль.',
  wrongCode: 'Неверный код восстановления.',
  noRecovery: 'В этом хранилище нет кода восстановления.',
  saveFailed: 'Не удалось сохранить хранилище на устройстве. Повторите.',
};
export const NO_RECOVERY_WARNING =
  'Мастер-пароль невозможно восстановить. Если вы его забудете, доступ к данным будет потерян навсегда.';
