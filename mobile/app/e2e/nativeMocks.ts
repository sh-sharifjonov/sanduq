// Нативная граница Android-приложения: подменены только SDK. Весь код mobile/app/src и packages/* — настоящий.

/** libsodium: контракт react-native-libsodium (AAD — только строка), криптография — libsodium-wrappers-sumo. */
jest.mock('react-native-libsodium', () => {
  const sumo = jest.requireActual('libsodium-wrappers-sumo');
  const aad = (ad: unknown) => {
    if (typeof ad !== 'string') throw new Error('input type not yet implemented');
    return sumo.from_string(ad);
  };
  const own: Record<string, unknown> = {
    crypto_aead_xchacha20poly1305_ietf_encrypt: (m: Uint8Array, ad: unknown, nsec: null, npub: Uint8Array, key: Uint8Array) =>
      sumo.crypto_aead_xchacha20poly1305_ietf_encrypt(m, aad(ad), nsec, npub, key),
    crypto_aead_xchacha20poly1305_ietf_decrypt: (nsec: null, c: Uint8Array, ad: unknown, npub: Uint8Array, key: Uint8Array) =>
      sumo.crypto_aead_xchacha20poly1305_ietf_decrypt(nsec, c, aad(ad), npub, key),
  };
  // Proxy: функции sumo появляются только после `ready`.
  return {
    __esModule: true,
    default: new Proxy({}, { get: (_t, name: string) => own[name] ?? sumo[name] }),
    base64_variants: { ORIGINAL: 1 },
  };
});

/** Файлы приложения — в памяти. `files` доступен тесту через jest.requireMock. */
jest.mock('expo-file-system/legacy', () => {
  const files = new Map<string, string>();
  const read = async (uri: string) => {
    const v = files.get(uri);
    if (v === undefined) throw new Error('ENOENT');
    return v;
  };
  return {
    files,
    documentDirectory: 'file:///data/user/0/app/files/',
    getInfoAsync: async (uri: string) => ({ exists: files.has(uri) }),
    readAsStringAsync: read,
    writeAsStringAsync: async (uri: string, content: string) => void files.set(uri, content),
    moveAsync: async ({ from, to }: { from: string; to: string }) => { files.set(to, await read(from)); files.delete(from); },
    deleteAsync: async (uri: string) => void files.delete(uri),
    StorageAccessFramework: {},
  };
});

/** Google Sign-In SDK: вход уже одобрен; токен выдаёт тест (`session.token`). */
jest.mock('@react-native-google-signin/google-signin', () => {
  const session = { token: '' };
  const success = { type: 'success', data: { scopes: ['https://www.googleapis.com/auth/drive.file'] } };
  return {
    session,
    statusCodes: { SIGN_IN_REQUIRED: '4', SIGN_IN_CANCELLED: '12501' },
    GoogleSignin: {
      configure: () => undefined,
      hasPlayServices: async () => true,
      signIn: async () => success,
      signInSilently: async () => success,
      signOut: async () => null,
      getTokens: async () => ({ accessToken: session.token }),
      clearCachedAccessToken: async () => null,
      getCurrentUser: () => null,
    },
  };
});
