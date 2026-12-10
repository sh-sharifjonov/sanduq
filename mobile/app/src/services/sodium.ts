// libsodium для ядра. react-native-libsodium (native) не реализует часть интерфейса `Sodium` ядра:
// `from_string`, `memzero` и `base64_variants` в default-экспорте. Адаптер добавляет только их, без криптографии;
// всё остальное — напрямую из библиотеки.
import _sodium, { base64_variants } from 'react-native-libsodium';
import type { Sodium } from '../../../../packages/core/src/sanduq';

const encoder = new TextEncoder();
// fatal: AAD ядра — всегда UTF-8 текст (заголовок + "/key" | "/data"); невалидный UTF-8 — ошибка, а не тихая замена.
const decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Нативная библиотека принимает AAD только строкой и сама кодирует её в UTF-8, а ядро передаёт байты
 * (`from_string(...)`). Байты → строка → те же UTF-8 байты в нативном коде: AAD совпадает побайтно.
 */
const aadToString = (ad: Uint8Array | string | null): string =>
  typeof ad === 'string' ? ad : decoder.decode(ad ?? new Uint8Array(0));

/**
 * Ограничение (docs/SECURITY.md §3): memzero — `fill(0)` JS-буфера, best-effort, без гарантии
 * затирания как у libsodium.
 */
export function createSodium(lib: typeof _sodium = _sodium, variants: { ORIGINAL: number } = base64_variants): Sodium {
  const adapted = {
    crypto_pwhash: lib.crypto_pwhash,
    crypto_aead_xchacha20poly1305_ietf_encrypt: (m: Uint8Array, ad: Uint8Array, nsec: null, npub: Uint8Array, key: Uint8Array) =>
      lib.crypto_aead_xchacha20poly1305_ietf_encrypt(m, aadToString(ad), nsec, npub, key),
    crypto_aead_xchacha20poly1305_ietf_decrypt: (nsec: null, c: Uint8Array, ad: Uint8Array, npub: Uint8Array, key: Uint8Array) =>
      lib.crypto_aead_xchacha20poly1305_ietf_decrypt(nsec, c, aadToString(ad), npub, key),
    randombytes_buf: lib.randombytes_buf,
    to_string: lib.to_string,
    to_base64: lib.to_base64,
    from_base64: lib.from_base64,
    crypto_pwhash_ALG_ARGON2ID13: lib.crypto_pwhash_ALG_ARGON2ID13,
    from_string: (s: string) => encoder.encode(s),
    memzero: (b: Uint8Array) => { b.fill(0); },
    base64_variants: { ORIGINAL: variants.ORIGINAL },
  };
  return adapted as unknown as Sodium;
}

let ready: Promise<Sodium> | undefined;

/** Инициализирует libsodium (один раз) и возвращает объект интерфейса `Sodium` ядра. */
export function getSodium(): Promise<Sodium> {
  ready ??= _sodium.ready.then(() => createSodium());
  return ready;
}
