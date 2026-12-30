// Вход в Google (Android/iOS) через @react-native-google-signin/google-signin.
// Scope — только drive.file. Токены наружу не логируются и нигде не сохраняются нами:
// их хранит и обновляет нативный SDK (getTokens / clearCachedAccessToken).
import { DRIVE_FILE_SCOPE, type TokenProvider } from '../../../../packages/sync/src/GoogleDriveRemote';
import { RemoteStorageError } from '../../../../packages/sync/src/syncTypes';
import { isGoogleConfigured, type GoogleClientIds } from './googleAuthConfig';

export const GOOGLE_SETUP_DOC = 'docs/GOOGLE_SETUP.md';
/** Минимум SDK, нужный приложению (подменяется в тестах). */
export interface GoogleSignInSdk {
  configure(options: { scopes: string[]; webClientId?: string; iosClientId?: string }): void;
  signIn(): Promise<{ type: string; data?: { scopes?: string[] } }>;
  signInSilently(): Promise<{ type: string; data?: { scopes?: string[] } }>;
  signOut(): Promise<unknown>;
  getTokens(): Promise<{ accessToken: string }>;
  clearCachedAccessToken(token: string): Promise<unknown>;
  /** Вошедший пользователь из кэша SDK (без сети). */
  getCurrentUser(): { user: { email: string } } | null;
  hasPlayServices(options?: { showPlayServicesUpdateDialog?: boolean }): Promise<boolean>;
  /** Коды ошибок SDK (числовые строки, зависят от платформы). */
  statusCodes: { SIGN_IN_REQUIRED: string; SIGN_IN_CANCELLED: string };
}

export type GoogleAuthConfig = GoogleClientIds;

export type SignInOutcome =
  | { ok: true }
  | { ok: false; reason: 'notConfigured' | 'cancelled' | 'noDriveAccess' | 'failed' };

/** Из `EXPO_PUBLIC_*` (значения подставляет Metro при сборке; в репозитории их нет). */
export function configFromEnv(env: Record<string, string | undefined> = process.env): GoogleAuthConfig {
  const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
  return {
    webClientId: clean(env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID),
    iosClientId: clean(env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID),
  };
}

export class GoogleAccount implements TokenProvider {
  private configured = false;
  private signedIn = false;
  /** Вышли кнопкой: тихо не входим обратно, даже если SDK не смог забыть аккаунт. */
  private signedOut = false;

  /** `sdk` — фабрика: нативный модуль не загружается, пока вход не нужен (и в тестах без него). */
  constructor(
    private readonly sdk: () => GoogleSignInSdk,
    private readonly config: GoogleAuthConfig,
    /** Правило «настроено ли» зависит от платформы (googleAuthConfig.android/.ios); подменяется в тестах. */
    private readonly configured_: (ids: GoogleClientIds) => boolean = isGoogleConfigured,
  ) {}

  /** Есть ли идентификаторы клиента. Без них вход не предлагается. */
  isConfigured(): boolean {
    return this.configured_(this.config);
  }

  isSignedIn(): boolean { return this.signedIn; }

  /** Почта подключённого аккаунта — для Настроек; не сохраняется. */
  email(): string | null {
    if (!this.signedIn) return null;
    try { return this.sdk().getCurrentUser()?.user.email ?? null; } catch { return null; }
  }

  /** Тихое восстановление входа при старте/разблокировке. */
  async restore(): Promise<boolean> {
    if (!this.isConfigured() || this.signedOut) return false;
    try {
      this.ensureConfigured();
      const r = await this.sdk().signInSilently();
      // Пока ждали, пользователь мог войти или выйти сам — его действие важнее.
      if (r.type === 'success' && hasDriveScope(r.data?.scopes) && !this.signedOut) this.signedIn = true;
    } catch { /* нет сети или сохранённого входа — остаёмся как были */ }
    return this.signedIn;
  }

  async signIn(): Promise<SignInOutcome> {
    if (!this.isConfigured()) return { ok: false, reason: 'notConfigured' };
    try {
      this.ensureConfigured();
      await this.sdk().hasPlayServices({ showPlayServicesUpdateDialog: true });
      const r = await this.sdk().signIn();
      if (r.type !== 'success') return { ok: false, reason: 'cancelled' };
      if (!hasDriveScope(r.data?.scopes)) { await this.signOut(); return { ok: false, reason: 'noDriveAccess' }; }
      this.signedIn = true;
      this.signedOut = false;
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: errorCode(e) === this.sdk().statusCodes.SIGN_IN_CANCELLED ? 'cancelled' : 'failed' };
    }
  }

  async signOut(): Promise<void> {
    this.signedIn = false;
    this.signedOut = true;
    try { await this.sdk().signOut(); } catch { /* уже вышли */ }
  }

  // ---- TokenProvider ----

  async getAccessToken(): Promise<string> {
    if (!this.isConfigured() || !this.signedIn) throw new RemoteStorageError('unauthorized', 'Not signed in to Google.');
    try {
      return (await this.sdk().getTokens()).accessToken;
    } catch (e) {
      throw this.tokenError(e);
    }
  }

  async refreshAccessToken(stale: string): Promise<string> {
    try {
      await this.sdk().clearCachedAccessToken(stale);
      return (await this.sdk().getTokens()).accessToken;
    } catch (e) {
      throw this.tokenError(e);
    }
  }

  private ensureConfigured(): void {
    if (this.configured) return;
    this.sdk().configure({
      scopes: [DRIVE_FILE_SCOPE],
      ...(this.config.webClientId ? { webClientId: this.config.webClientId } : {}),
      ...(this.config.iosClientId ? { iosClientId: this.config.iosClientId } : {}),
    });
    this.configured = true;
  }

  /** Вход пропал — нужен вход заново; прочее (сеть и т.п.) — повторить позже. Текст исключения не пробрасываем. */
  private tokenError(e: unknown): RemoteStorageError {
    const code = errorCode(e);
    const codes = this.sdk().statusCodes;
    if (code === codes.SIGN_IN_REQUIRED || code === codes.SIGN_IN_CANCELLED) {
      this.signedIn = false;
      return new RemoteStorageError('unauthorized', 'Google sign-in required.');
    }
    return new RemoteStorageError('transient', 'Could not get a Google access token.');
  }
}

function hasDriveScope(scopes: readonly string[] | undefined): boolean {
  // SDK может не вернуть список — тогда доверяем запросу scope при входе.
  return scopes === undefined || scopes.length === 0 || scopes.includes(DRIVE_FILE_SCOPE);
}

function errorCode(e: unknown): string | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' || typeof code === 'number' ? String(code) : undefined;
}

/** Реальный SDK (нативный модуль). Загружается только при первом обращении. */
export function nativeGoogleSdk(): GoogleSignInSdk {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GoogleSignin, statusCodes } = require('@react-native-google-signin/google-signin') as
    typeof import('@react-native-google-signin/google-signin');
  return { ...GoogleSignin, statusCodes } as unknown as GoogleSignInSdk;
}
