import type { GoogleClientIds } from './googleAuthConfig';

/** iOS: нужен iOS OAuth-клиент (EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID); web-клиент не помогает. */
export function isGoogleConfigured(ids: GoogleClientIds): boolean {
  return Boolean(ids.iosClientId);
}
