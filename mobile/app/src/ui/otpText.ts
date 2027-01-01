// Тексты раздела «Коды 2FA» (ADR 0016, UI.md «Коды 2FA»).
export const CODES_TITLE = 'Коды 2FA';
export const CODES_EMPTY_TITLE = 'Кодов пока нет';
export const CODES_EMPTY = 'Добавьте QR-код с сайта или перенесите все коды из Google Authenticator.';
export const SCAN_SITE = 'Сканировать QR-код сайта';
export const SCAN_GOOGLE = 'Перенести из Google Authenticator';
export const ENTER_KEY = 'Ввести ключ вручную';

export const SITE_HINT = 'На сайте откройте настройки входа в два шага, выберите приложение-аутентификатор и наведите камеру на QR-код.';
export const GOOGLE_HINT = 'В Google Authenticator откройте меню → «Перенести аккаунты» → «Экспорт» и наведите камеру на QR-код. '
  + 'Если он на этом же телефоне, покажите QR-код на другом. В этом QR-коде все ваши ключи: не отправляйте его и не храните снимки.';
export const PASTE_LABEL = 'Вставить ссылку из буфера';
export const PASTE_EMPTY = 'В буфере нет ссылки otpauth://. Скопируйте её и нажмите ещё раз.';
export const NO_CAMERA_ACCESS = 'Нет доступа к камере. Разрешите его в настройках телефона или вставьте скопированную ссылку.';
export const NO_CAMERA = 'Сканировать камерой здесь нельзя. Вставьте скопированную ссылку или введите ключ при правке записи.';
export const SLOW_MS = 8000;
export const SLOW_HINT = 'Не читается? Прибавьте яркость экрана с QR-кодом и держите телефон прямо, в 15–25 см от него. Если картинка размыта, отодвиньте телефон и нажмите на код в окне камеры.';
export const SLOW_HINT_GOOGLE = `${SLOW_HINT} Если аккаунтов много, выберите в Google Authenticator для экспорта три-четыре: QR-код станет крупнее.`;
export const CAMERA_FAILED = 'Камера не запустилась. Закройте другие приложения с камерой и попробуйте снова.';

export const partsText = (have: number, count: number, missing: readonly number[]) =>
  `Готово QR-кодов: ${have} из ${count}. Покажите следующий: ${missing.join(', ')}.`;
export const GOOGLE_ACCOUNT_WARNING = 'Среди них код вашего Google-аккаунта. Хранилище лежит в Google Диске: если код останется только в Sanduq, '
  + 'на новом телефоне вы не войдёте ни в Google, ни в Sanduq. Оставьте его и в Google Authenticator, а резервные коды Google запишите на бумаге.';
export const TOGETHER_TEXT = 'Пароль и код будут лежать в одном хранилище: кто откроет его, получит оба.';
export const skippedText = { hotp: 'Код по счётчику (HOTP): Sanduq его не поддерживает', unsupported: 'Sanduq не поддерживает такой код' } as const;
export const KEEP_OLD_TEXT = 'Не удаляйте коды из прежнего приложения, пока не войдёте на каждый сайт с кодом из Sanduq.';
export const NOT_APPLIED_TEXT = 'Не добавлены: запись удалили или в ней уже появился другой код';
