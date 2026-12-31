// Тексты статуса синхронизации (UI.md §4: без технических деталей и без данных хранилища).
import type { SyncIndicator } from '../sync/SyncController';
import { GOOGLE_SETUP_DOC } from '../sync/GoogleAuth';

export function agoText(from: number | null, now: number): string {
  if (from === null) return 'ещё не проверялось';
  const min = Math.floor(Math.max(0, now - from) / 60_000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} ч назад` : `${Math.floor(h / 24)} дн назад`;
}

export const PENDING_TEXT = 'Изменения не отправлены в Drive';

/** `pending` — режим «только Drive»: правки лежат на устройстве, пока не загружены. */
export function syncStatusText(indicator: SyncIndicator, lastSyncedAt: number | null, now: number, pending = false): string {
  if (pending && indicator !== 'syncing') return PENDING_TEXT;
  switch (indicator) {
    case 'idle': return lastSyncedAt === null ? 'Не синхронизировано' : `Проверено ${agoText(lastSyncedAt, now)}`;
    case 'syncing': return 'Синхронизация…';
    case 'synced': return `Синхронизировано ${agoText(lastSyncedAt, now)}`;
    case 'offline': return 'Офлайн — повторим позже';
    case 'notConfigured': return 'Вход в Google не настроен';
    case 'signedOut': return 'Не выполнен вход в Google';
    case 'authRequired': return 'Нужен вход в Google';
    case 'accessRevoked': return 'Доступ к Drive отозван';
    case 'needsPassword': return 'Нужен пароль';
    case 'differentVault': return 'Другое хранилище в Drive';
    case 'remoteChanged': return 'Файл в Drive изменился — синхронизирую заново';
    case 'remoteMissing': return 'Файл пропал из Drive';
    case 'remoteCorrupted': return 'Файл в Drive повреждён';
    case 'updateRequired': return 'Обновите приложение';
    case 'error': return 'Ошибка синхронизации';
  }
}

/** Подробности для диалога по тапу на статус. */
export const syncDetailText: Partial<Record<SyncIndicator, string>> = {
  notConfigured: `Нет идентификаторов OAuth-клиента Google. Добавьте их по инструкции в ${GOOGLE_SETUP_DOC} и пересоберите приложение.`,
  signedOut: 'Хранилище работает локально. Войдите в Google, чтобы синхронизировать его через ваш Google Drive.',
  authRequired: 'Сессия Google истекла. Войдите снова — данные на устройстве целы.',
  accessRevoked: 'Доступ приложения к Google Drive отозван. Войдите снова и разрешите доступ.',
  differentVault: 'В этом Google-аккаунте уже есть другое хранилище Sanduq. Ничего не изменено ни на устройстве, ни в Drive.',
  remoteCorrupted: 'Файл хранилища в Drive повреждён. Мы его не перезаписываем; ваши записи на устройстве целы. Файл можно исправить или вернуть записи из прошлой версии.',
  updateRequired: 'Файл в Drive записан более новой версией Sanduq. Обновите приложение; запись в Drive отключена.',
  error: 'Не удалось выполнить синхронизацию. Данные на устройстве целы.',
};

export const SIGN_IN_FAILED_TEXT: Record<'notConfigured' | 'cancelled' | 'noDriveAccess' | 'failed' | 'network', string> = {
  notConfigured: syncDetailText.notConfigured!,
  cancelled: 'Вход отменён.',
  noDriveAccess: 'Для синхронизации нужно разрешить доступ к данным приложения в Google Drive.',
  failed: `Не удалось войти в Google. Проверьте настройки OAuth-клиента (${GOOGLE_SETUP_DOC}) и повторите.`,
  network: 'Не удалось связаться с Google Drive. Проверьте сеть.',
};

export const OVERWRITE_LABEL = 'Заменить файл в Drive моим';
export const OVERWRITE_CONFIRM = 'Хранилище в Drive будет заменено вашим. Другое хранилище пропадёт, если у вас нет его копии.';
export const MISSING_TRASH_HINT = 'Если вы удалили vault.sanduq в Drive — восстановите его из корзины, иначе будет загружена копия с устройства.';

export const NO_REMOTE_HINT = 'В вашем Google Drive хранилища нет. Создайте новое — первая синхронизация загрузит его в Drive.';
