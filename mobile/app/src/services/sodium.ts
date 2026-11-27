// libsodium для ядра. react-native-libsodium (native) не реализует часть интерфейса `Sodium` ядра:
// `from_string`, `memzero` и `base64_variants` в default-экспорте. Адаптер добавляет только их, без криптографии;
// всё остальное — напрямую из библиотеки.
import _sodium, { base64_variants } from 'react-native-libsodium';
import type { Sodium } from '../../../core/src/sanduq';

const encoder = new TextEncoder();

/**
 * Ограничение (docs/SECURITY.md §3): memzero — `fill(0)` JS-буфера, best-effort, без гарантии
 * затирания как у libsodium.
 */
export function createSodium(lib: typeof _sodium = _sodium, variants: { ORIGINAL: number } = base64_variants): Sodium {
  const adapted = {
    crypto_pwhash: lib.crypto_pwhash,
    crypto_aead_xchacha20poly1305_ietf_encrypt: lib.crypto_aead_xchacha20poly1305_ietf_encrypt,
    crypto_aead_xchacha20poly1305_ietf_decrypt: lib.crypto_aead_xchacha20poly1305_ietf_decrypt,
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
