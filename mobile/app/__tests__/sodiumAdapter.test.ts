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
