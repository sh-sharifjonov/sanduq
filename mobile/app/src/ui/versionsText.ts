// Тексты «Прошлых версий» (ревизии файла в Drive): без технических деталей, те же смыслы, что в вебе.
import type { SyncResult, VersionOpen } from '../../../../packages/sync/src/syncTypes';
import type { VersionField, VersionItem } from '../../../../packages/core/src/restore';

export const VERSIONS_TITLE = 'Прошлые версии';
export const VERSIONS_HINT = 'Вернуть удалённые или изменённые записи';
export const PICK_VERSION = 'Выбрать прошлую версию';
export const VERSIONS_INTRO = 'Версия открывается только для просмотра: ни хранилище, ни файл в Drive от этого не меняются. Google хранит версии около 30 дней.';
export const VERSIONS_EMPTY = 'Прошлых версий нет. Google хранит их около 30 дней; после смены пароля старые версии могли быть удалены.';
export const VERSIONS_NO_FILE = 'Файла хранилища в Google Drive нет, поэтому нет и прошлых версий.';
export const VERSION_PASSWORD_HINT = 'Введите мастер-пароль, который действовал, когда версия была сохранена.';
export const VERSION_OTHER = 'Это версия другого хранилища, которое раньше лежало в этом файле.';
export const DRIVE_CORRUPTED = 'Файл хранилища в Google Drive повреждён и не открывается. Мы его не меняем. Можно открыть одну из прошлых версий.';

export const versionOpenError: Record<Exclude<VersionOpen['status'], 'opened' | 'needsPassword'> | 'failed', string> = {
  offline: 'Нет связи с Google Drive. Прошлые версии хранятся только там.',
  authRequired: 'Нужно войти в Google: прошлые версии хранятся только в Google Drive.',
  accessRevoked: 'Доступ Sanduq к Google Drive отозван. Войдите в Google снова.',
  gone: 'Google уже удалил эту версию. Выберите другую.',
  corrupted: 'Эта версия повреждена. Выберите другую.',
  updateRequired: 'Эта версия записана более новой версией Sanduq. Обновите приложение.',
  wrongPassword: 'Неверный мастер-пароль.',
  failed: 'Не удалось открыть версию. Попробуйте ещё раз.',
};

const FIELDS: Record<VersionField, string> = {
  title: 'название', username: 'логин', password: 'пароль', url: 'URL', notes: 'заметки', totp: 'TOTP', backupCodes: 'коды восстановления', folder: 'папка',
};
const STATES: Record<VersionItem['state'], string> = { missing: 'Удалена', changed: 'Изменена', same: 'Без изменений' };
export const itemStateText = (i: VersionItem): string => STATES[i.state] + (i.fields.length > 0 ? `: ${i.fields.map((f) => FIELDS[f]).join(', ')}` : '');

export const versionSummary = (missing: number, changed: number): string => (missing + changed === 0
  ? 'Все записи этой версии есть в хранилище без изменений.'
  : `Сейчас удалено: ${missing}, изменено: ${changed}. Записи, добавленные позже, возврат не затронет.`);
export const restoreConfirmText = (changed: number): string => `Нынешние значения изменённых записей (${changed}) заменятся значениями из этой версии.`;

export const REPAIR_LABEL = 'Исправить файл в Drive';
export const REPAIR_TEXT = 'Файл в Google Drive повреждён. Sanduq объединит записи с этого устройства с последней читаемой версией из Drive и запишет результат вместо повреждённого файла.';
export const REPAIR_CONFIRM = 'Повреждённый файл в Google Drive будет заменён. Если читаемых версий нет, останутся только записи с этого устройства.';

const pad = (n: number) => String(n).padStart(2, '0');
export function versionDate(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function repairText(r: SyncResult | null): string {
  switch (r?.status) {
    case 'merged': case 'uploaded': return 'Файл в Google Drive исправлен.';
    case 'remoteChanged': return 'Файл в Drive изменился. Ничего не записано, синхронизация запущена заново.';
    case 'needsPassword': return 'На другом устройстве сменили мастер-пароль. Введите его и повторите.';
    case 'updateRequired': return 'В Drive есть версия, записанная более новым Sanduq. Обновите приложение; ничего не записано.';
    case 'remoteMissing': return 'Файла в Google Drive больше нет. Ничего не записано.';
    case 'offline': case 'authRequired': case 'accessRevoked': return versionOpenError[r.status];
    default: return 'Не удалось исправить файл. Попробуйте ещё раз.';
  }
}
