// Динамическая конфигурация Expo поверх app.json: подключает config plugin Google Sign-In.
// Идентификаторы OAuth-клиентов — из .env (в git не попадает, пример — .env.example), см. docs/GOOGLE_SETUP.md.
import type { ConfigContext, ExpoConfig } from 'expo/config';

const SCHEME_PREFIX = 'com.googleusercontent.apps.';
const CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';
/** Значение для prebuild без настроек: plugin требует схему, а вход без client ID всё равно отключён в приложении. */
export const UNCONFIGURED_URL_SCHEME = `${SCHEME_PREFIX}unconfigured`;

/**
 * URL scheme iOS (`REVERSED_CLIENT_ID`): явный `GOOGLE_IOS_URL_SCHEME` или выводится из iOS client ID
 * (`123-abc.apps.googleusercontent.com` → `com.googleusercontent.apps.123-abc`).
 */
export function iosUrlScheme(env: Record<string, string | undefined>): string {
  const explicit = env.GOOGLE_IOS_URL_SCHEME?.trim();
  if (explicit) return explicit;
  const clientId = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (clientId?.endsWith(CLIENT_ID_SUFFIX)) return SCHEME_PREFIX + clientId.slice(0, -CLIENT_ID_SUFFIX.length);
  return UNCONFIGURED_URL_SCHEME;
}

export function withGoogleSignIn(config: ExpoConfig, env: Record<string, string | undefined> = process.env): ExpoConfig {
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['@react-native-google-signin/google-signin', { iosUrlScheme: iosUrlScheme(env) }],
    ],
  };
}

export default ({ config }: ConfigContext): ExpoConfig => withGoogleSignIn(config as ExpoConfig);
