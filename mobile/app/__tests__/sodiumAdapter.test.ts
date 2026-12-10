import _sumo from 'libsodium-wrappers-sumo';
import expected from '../../../test-vectors/vault-from-csharp.expected.json';
import { createSodium } from '../src/services/sodium';

jest.mock('react-native-libsodium', () => ({ __esModule: true, default: {}, base64_variants: { ORIGINAL: 1 } }));

const STRINGS = ['hello world', 'Пароль-café', 'café', 'café', '😀', 'a😀б', '', expected.password];

describe('адаптер sodium', () => {
  let ref: typeof _sumo;
  let adapted: ReturnType<typeof createSodium>;
  beforeAll(async () => {
    await _sumo.ready;
    ref = _sumo;
    adapted = createSodium(ref as never, ref.base64_variants);
  });

  test.each(STRINGS)('from_string побайтно как libsodium: %j', (s) => {
    expect(Array.from(adapted.from_string(s))).toEqual(Array.from(ref.from_string(s)));
  });

  test.each(STRINGS)('to_string — обратно: %j', (s) => {
    expect(adapted.to_string(adapted.from_string(s))).toBe(s);
    expect(adapted.to_string(ref.from_string(s))).toBe(s);
  });

  test('memzero обнуляет буфер', () => {
    const b = new Uint8Array([1, 2, 3]);
    adapted.memzero(b);
    expect(Array.from(b)).toEqual([0, 0, 0]);
  });

  test('base64_variants.ORIGINAL совпадает с libsodium', () => {
    expect(adapted.base64_variants.ORIGINAL).toBe(ref.base64_variants.ORIGINAL);
  });
});

// Поддельная библиотека с контрактом нативной react-native-libsodium 1.7.0: AAD — только строка,
// нативный код кодирует её в UTF-8. Крипто — из libsodium-wrappers-sumo.
function nativeLike(s: typeof _sumo) {
  const aad = (ad: unknown) => {
    if (typeof ad !== 'string') throw new Error('input type not yet implemented');
    return s.from_string(ad);
  };
  return {
    ...s,
    crypto_aead_xchacha20poly1305_ietf_encrypt: (m: Uint8Array, ad: unknown, nsec: null, npub: Uint8Array, key: Uint8Array) =>
      s.crypto_aead_xchacha20poly1305_ietf_encrypt(m, aad(ad), nsec, npub, key),
    crypto_aead_xchacha20poly1305_ietf_decrypt: (nsec: null, c: Uint8Array, ad: unknown, npub: Uint8Array, key: Uint8Array) =>
      s.crypto_aead_xchacha20poly1305_ietf_decrypt(nsec, c, aad(ad), npub, key),
  };
}

describe('адаптер sodium с нативным контрактом (AAD — строка)', () => {
  beforeAll(async () => { await _sumo.ready; });
  const KDF = { ops: 1, mem: 8 * 1024 * 1024 };

  it('создание и открытие хранилища', () => {
    const { Vault } = require('../../../packages/core/src/sanduq');
    const s = createSodium(nativeLike(_sumo) as never, _sumo.base64_variants);
    const v = Vault.create(s, 'пароль-12345', KDF);
    v.add({ title: 'Почта' });
    const opened = Vault.open(s, v.save(), 'пароль-12345');
    expect(opened.entriesList.map((e: { title: string }) => e.title)).toEqual(['Почта']);
  });

  it('открывает файл, созданный C#, и совместим с ядром на чистом libsodium', () => {
    const { Vault } = require('../../../packages/core/src/sanduq');
    const s = createSodium(nativeLike(_sumo) as never, _sumo.base64_variants);
    const json = require('fs').readFileSync(require('path').join(__dirname, '../../../test-vectors/vault-from-csharp.json'), 'utf8');
    expect(Vault.open(s, json, expected.password).allEntries.length).toBe(expected.entries.length);
    const fromAdapter = Vault.create(s, 'пароль-12345', KDF).save();
    expect(() => Vault.open(_sumo as never, fromAdapter, 'пароль-12345')).not.toThrow();
  });
});
