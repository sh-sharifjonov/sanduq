import type { GoogleClientIds } from './googleAuthConfig';

/**
 * Android: клиент Google находится по package + SHA-1, access token со scope drive.appdata из getTokens()
 * web-клиента не требует (webClientId нужен только для idToken / serverAuthCode — они не используются).
 * Поэтому вход доступен всегда; webClientId, если задан, просто передаётся в configure.
 */
export function isGoogleConfigured(_ids: GoogleClientIds): boolean {
  return true;
}
