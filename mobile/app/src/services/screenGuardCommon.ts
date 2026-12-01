// Общие типы и тексты защиты экрана (SECURITY.md §4). Реализации — screenGuard(.android|.ios).ts.

export interface ScreenGuard {
  /** Скриншоты и запись экрана заблокированы системой (Android: FLAG_SECURE). */
  readonly blocksScreenshots: boolean;
  /** Закрывать содержимое заглушкой, пока приложение не active (iOS: снимок в переключателе приложений). */
  readonly coversWhenInactive: boolean;
  /** Включить защиту; вызывается один раз при старте. */
  enable(): Promise<void>;
}

/** Строки для Настроек → «Что поддерживается на этом устройстве». */
export function screenGuardSupportText(g: ScreenGuard): string {
  if (g.blocksScreenshots) return 'Скриншоты и запись экрана заблокированы; в списке приложений содержимое скрыто.';
  if (g.coversWhenInactive) {
    return 'Блокировка скриншотов на iOS невозможна. В переключателе приложений содержимое закрыто заглушкой; ' +
      'запись экрана и скриншоты система не запрещает.';
  }
  return 'Блокировка скриншотов и скрытие содержимого в списке приложений не поддерживаются.';
}
