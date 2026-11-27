// Запасной вариант (не Android/iOS): вход доступен, если задан хоть один client ID.
// Платформенные правила — googleAuthConfig.android.ts / googleAuthConfig.ios.ts (CLAUDE.md: OS-проверки только там).
export interface GoogleClientIds { webClientId?: string; iosClientId?: string }

export function isGoogleConfigured(ids: GoogleClientIds): boolean {
  return Boolean(ids.webClientId || ids.iosClientId);
}
