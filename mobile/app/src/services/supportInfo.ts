// Настройки → Безопасность → «Что поддерживается на этом устройстве» (CLAUDE.md: ограничения ОС не скрываем).
import { screenGuardSupportText, type ScreenGuard } from './screenGuardCommon';

export interface SupportInput {
  guard: ScreenGuard;
  /** Нативный модуль sanduq-clipboard собран в приложение (метка «секрет» ставится). */
  sensitiveClipboard: boolean;
  biometricAvailable: boolean;
  /** Системе можно назвать Sanduq сервисом автозаполнения (Android 8+, ADR 0014). */
  autofill: boolean;
  /** Камера читает QR-коды 2FA (модуль sanduq-qr, ADR 0016). */
  qrScanner: boolean;
  os: 'ios' | 'android' | 'other';
}

export interface SupportLine { title: string; text: string }

export function buildSupportLines(i: SupportInput): SupportLine[] {
  const clipboard = i.sensitiveClipboard
    ? (i.os === 'ios'
      ? 'Очистка через 30 с; копия не уходит на другие устройства Apple (localOnly), система сама стирает её по сроку.'
      : 'Очистка через 30 с; на Android 13+ текст помечен как конфиденциальный (скрыт в подсказках буфера), на более старых версиях — только очистка.')
    : 'Очистка через 30 с и при блокировке. Метка «конфиденциально» недоступна в этой сборке.';
  return [
    { title: 'Автоблокировка', text: 'Хранилище блокируется после ухода приложения в фон (в том числе при выключении экрана).' },
    { title: 'Скриншоты', text: screenGuardSupportText(i.guard) },
    { title: 'Буфер обмена', text: clipboard },
    {
      title: 'Биометрия',
      text: i.biometricAvailable
        ? 'Доступна. Хранится ключ хранилища (не мастер-пароль) в защищённом хранилище устройства; сбрасывается при смене биометрии и через 7 дней без ввода мастер-пароля.'
        : 'Недоступна: на устройстве нет биометрии или она не настроена.',
    },
    {
      title: 'Автозаполнение',
      text: i.autofill
        ? 'Доступно в приложениях и браузерах: включается выше, заполняет только выбранную вами запись. Новые пароли не сохраняет.'
        : i.os === 'ios'
          ? 'На iOS не поддерживается: скопируйте логин и пароль из записи.'
          : 'Не поддерживается: нужен Android 8 или новее с включённым автозаполнением. Скопируйте логин и пароль из записи.',
    },
    {
      title: 'QR-коды 2FA',
      text: i.qrScanner
        ? 'Камера читает код сайта и экспорт Google Authenticator. Распознавание на телефоне: кадры не сохраняются и никуда не отправляются.'
        : 'Сканировать камерой здесь нельзя: вставьте ключ или ссылку otpauth:// текстом.',
    },
  ];
}
