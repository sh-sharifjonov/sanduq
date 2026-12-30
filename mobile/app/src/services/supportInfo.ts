// Настройки → Безопасность → «Что поддерживается на этом устройстве» (CLAUDE.md: ограничения ОС не скрываем).
import { screenGuardSupportText, type ScreenGuard } from './screenGuardCommon';

export interface SupportInput {
  guard: ScreenGuard;
  /** Нативный модуль sanduq-clipboard собран в приложение (метка «секрет» ставится). */
  sensitiveClipboard: boolean;
  biometricAvailable: boolean;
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
    { title: 'Автозаполнение', text: 'В приложениях и на сайтах телефона пока нет: скопируйте логин и пароль из записи.' },
  ];
}
