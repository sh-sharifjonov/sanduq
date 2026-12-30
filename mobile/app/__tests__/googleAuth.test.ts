import { GoogleAccount, configFromEnv, type GoogleSignInSdk } from '../src/sync/GoogleAuth';
import { isGoogleConfigured as androidConfigured } from '../src/sync/googleAuthConfig.android';
import { isGoogleConfigured as iosConfigured } from '../src/sync/googleAuthConfig.ios';
import { DRIVE_FILE_SCOPE } from '../../../packages/sync/src/GoogleDriveRemote';

const CODES = { SIGN_IN_REQUIRED: '4', SIGN_IN_CANCELLED: '12501' };
const codeError = (code: string) => Object.assign(new Error('native'), { code });

type MockedSdk = {
  [K in keyof GoogleSignInSdk]: GoogleSignInSdk[K] extends (...a: infer A) => infer R ? jest.Mock<R, A> : GoogleSignInSdk[K];
};

function fakeSdk(over: Partial<GoogleSignInSdk> = {}): MockedSdk {
  const sdk = {
    configure: jest.fn(),
    signIn: jest.fn(async () => ({ type: 'success', data: { scopes: [DRIVE_FILE_SCOPE] } })),
    signInSilently: jest.fn(async () => ({ type: 'success', data: { scopes: [DRIVE_FILE_SCOPE] } })),
    signOut: jest.fn(async () => null),
    getTokens: jest.fn(async () => ({ accessToken: 'access-1' })),
    clearCachedAccessToken: jest.fn(async () => null),
    hasPlayServices: jest.fn(async () => true),
    getCurrentUser: jest.fn(() => ({ user: { email: 'me@example.com' } })),
    statusCodes: CODES,
    ...over,
  };
  return sdk as unknown as MockedSdk;
}

// Тесты общей логики — по правилу iOS (нужен iOS client ID); платформенные правила — ниже.
const account = (sdk: GoogleSignInSdk, config: { webClientId?: string; iosClientId?: string } = { iosClientId: 'ios-id' }) =>
  new GoogleAccount(() => sdk, config, iosConfigured);

describe('GoogleAccount', () => {
  test('без идентификаторов клиента вход не предлагается, SDK не трогается', async () => {
    const sdk = fakeSdk();
    const a = account(sdk, {});
    expect(a.isConfigured()).toBe(false);
    expect(await a.signIn()).toEqual({ ok: false, reason: 'notConfigured' });
    expect(await a.restore()).toBe(false);
    expect(sdk.configure).not.toHaveBeenCalled();
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  test('signIn: configure с единственным scope drive.file и client ID из настроек', async () => {
    const sdk = fakeSdk();
    const a = account(sdk, { webClientId: 'web-id', iosClientId: 'ios-id' });
    expect(await a.signIn()).toEqual({ ok: true });
    expect(sdk.configure).toHaveBeenCalledTimes(1);
    expect(sdk.configure).toHaveBeenCalledWith({ scopes: [DRIVE_FILE_SCOPE], webClientId: 'web-id', iosClientId: 'ios-id' });
    expect(a.isSignedIn()).toBe(true);
    await a.signIn();
    expect(sdk.configure).toHaveBeenCalledTimes(1);   // один раз
  });

  test('отмена пользователем: type=cancelled и код SIGN_IN_CANCELLED', async () => {
    const a1 = account(fakeSdk({ signIn: jest.fn(async () => ({ type: 'cancelled' })) }));
    expect(await a1.signIn()).toEqual({ ok: false, reason: 'cancelled' });
    const a2 = account(fakeSdk({ signIn: jest.fn(async () => { throw codeError(CODES.SIGN_IN_CANCELLED); }) }));
    expect(await a2.signIn()).toEqual({ ok: false, reason: 'cancelled' });
    expect(a2.isSignedIn()).toBe(false);
  });

  test('прочая ошибка входа — failed (текст исключения наружу не идёт)', async () => {
    const a = account(fakeSdk({ signIn: jest.fn(async () => { throw new Error('DEVELOPER_ERROR secret'); }) }));
    expect(await a.signIn()).toEqual({ ok: false, reason: 'failed' });
  });

  test('scope drive.file не выдан → вход отменяется (signOut), noDriveAccess', async () => {
    const sdk = fakeSdk({ signIn: jest.fn(async () => ({ type: 'success', data: { scopes: ['email'] } })) });
    const a = account(sdk);
    expect(await a.signIn()).toEqual({ ok: false, reason: 'noDriveAccess' });
    expect(sdk.signOut).toHaveBeenCalled();
    expect(a.isSignedIn()).toBe(false);
  });

  test('email: почта из кэша SDK только после входа; сбой SDK — null', async () => {
    const sdk = fakeSdk();
    const a = account(sdk);
    expect(a.email()).toBeNull();
    await a.signIn();
    expect(a.email()).toBe('me@example.com');
    sdk.getCurrentUser.mockImplementation(() => { throw new Error('x'); });
    expect(a.email()).toBeNull();
  });

  test('restore: тихий вход; нет сохранённого — не вошли', async () => {
    const a = account(fakeSdk());
    expect(await a.restore()).toBe(true);
    expect(a.isSignedIn()).toBe(true);
    const b = account(fakeSdk({ signInSilently: jest.fn(async () => ({ type: 'noSavedCredentialFound' })) }));
    expect(await b.restore()).toBe(false);
    const c = account(fakeSdk({ signInSilently: jest.fn(async () => { throw new Error('x'); }) }));
    expect(await c.restore()).toBe(false);
  });

  test('после выхода кнопкой тихого входа нет, пока пользователь не войдёт сам', async () => {
    const a = account(fakeSdk());
    await a.signIn();
    await a.signOut();
    expect(await a.restore()).toBe(false);
    expect((await a.signIn()).ok).toBe(true);
    expect(a.isSignedIn()).toBe(true);
  });

  test('getAccessToken: токен из getTokens; без входа — unauthorized', async () => {
    const sdk = fakeSdk();
    const a = account(sdk);
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'unauthorized' });
    await a.signIn();
    expect(await a.getAccessToken()).toBe('access-1');
  });

  test('refreshAccessToken: сбрасывает кэш отклонённого токена и берёт новый', async () => {
    const sdk = fakeSdk();
    const a = account(sdk);
    await a.signIn();
    sdk.getTokens.mockResolvedValueOnce({ accessToken: 'access-2' });
    expect(await a.refreshAccessToken('access-1')).toBe('access-2');
    expect(sdk.clearCachedAccessToken).toHaveBeenCalledWith('access-1');
  });

  test('обновление не вышло: SIGN_IN_REQUIRED → unauthorized (и выход), сеть → transient', async () => {
    const sdk = fakeSdk();
    const a = account(sdk);
    await a.signIn();
    sdk.getTokens.mockRejectedValueOnce(codeError(CODES.SIGN_IN_REQUIRED));
    await expect(a.refreshAccessToken('x')).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(a.isSignedIn()).toBe(false);

    await a.signIn();
    sdk.getTokens.mockRejectedValueOnce(new Error('network'));
    await expect(a.refreshAccessToken('x')).rejects.toMatchObject({ kind: 'transient' });
    expect(a.isSignedIn()).toBe(true);
  });

  test('сообщения RemoteStorageError не содержат токен', async () => {
    const sdk = fakeSdk({ getTokens: jest.fn(async () => { throw new Error('Bearer access-1'); }) });
    const a = account(sdk);
    await a.signIn();
    const e = await a.getAccessToken().catch((x: unknown) => x as Error);
    expect((e as Error).message).not.toContain('access-1');
  });

  test('signOut: выход в SDK, дальше токен не выдаётся', async () => {
    const sdk = fakeSdk();
    const a = account(sdk);
    await a.signIn();
    await a.signOut();
    expect(sdk.signOut).toHaveBeenCalled();
    expect(a.isSignedIn()).toBe(false);
    await expect(a.getAccessToken()).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  test('configFromEnv: пустые значения = не заданы', () => {
    expect(configFromEnv({})).toEqual({ webClientId: undefined, iosClientId: undefined });
    expect(configFromEnv({ EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: ' w ', EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '' }))
      .toEqual({ webClientId: 'w', iosClientId: undefined });
  });
});

describe('платформенное правило «настроено ли»', () => {
  test('Android без переменных — настроено; web-клиент не нужен', () => {
    expect(androidConfigured({})).toBe(true);
    expect(androidConfigured({ webClientId: 'w' })).toBe(true);
  });

  test('Android без web-клиента: вход идёт, в configure нет webClientId', async () => {
    const sdk = fakeSdk();
    const a = new GoogleAccount(() => sdk, {}, androidConfigured);
    expect(a.isConfigured()).toBe(true);
    expect(await a.signIn()).toEqual({ ok: true });
    expect(sdk.configure).toHaveBeenCalledWith({ scopes: [DRIVE_FILE_SCOPE] });
  });

  test('Android с web-клиентом: он передаётся в configure', async () => {
    const sdk = fakeSdk();
    await new GoogleAccount(() => sdk, { webClientId: 'w' }, androidConfigured).signIn();
    expect(sdk.configure).toHaveBeenCalledWith({ scopes: [DRIVE_FILE_SCOPE], webClientId: 'w' });
  });

  test('iOS без iOS client ID — не настроено (web-клиент не помогает)', async () => {
    expect(iosConfigured({})).toBe(false);
    expect(iosConfigured({ webClientId: 'w' })).toBe(false);
    expect(iosConfigured({ iosClientId: 'i' })).toBe(true);
    const a = new GoogleAccount(() => fakeSdk(), { webClientId: 'w' }, iosConfigured);
    expect(await a.signIn()).toEqual({ ok: false, reason: 'notConfigured' });
  });
});
