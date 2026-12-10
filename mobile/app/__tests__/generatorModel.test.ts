import { PASSWORD_LIMITS, passwordCharSets, passwordEntropyBits } from '../../../packages/core/src/sanduq';
import {
  entropyLevel, entropyOf, initialOptions, regenerate, setLength, toggleExcludeSimilar, toggleSet,
} from '../src/services/generatorModel';
import { testSodium } from './helpers';

test('длина ограничивается пределами ядра и округляется', () => {
  const o = initialOptions();
  expect(setLength(o, 1).length).toBe(PASSWORD_LIMITS.minLength);
  expect(setLength(o, 999).length).toBe(PASSWORD_LIMITS.maxLength);
  expect(setLength(o, 12.6).length).toBe(13);
  expect(setLength(o, NaN).length).toBe(o.length);
});

test('последний набор символов выключить нельзя', () => {
  let o = initialOptions();
  o = toggleSet(toggleSet(toggleSet(o, 'lowercase'), 'uppercase'), 'digits');
  expect([o.lowercase, o.uppercase, o.digits, o.symbols]).toEqual([false, false, false, true]);
  expect(toggleSet(o, 'symbols')).toBe(o);
  expect(toggleSet(o, 'digits').digits).toBe(true);
});

test('энтропия растёт с длиной и размером алфавита и совпадает с ядром', () => {
  const o = initialOptions();
  expect(entropyOf(o)).toBe(passwordEntropyBits(o));
  expect(entropyOf(setLength(o, 40))).toBeGreaterThan(entropyOf(o));
  expect(entropyOf(toggleSet(o, 'symbols'))).toBeLessThan(entropyOf(o));
  expect(entropyLevel(40)).toBe('weak');
  expect(entropyLevel(75)).toBe('medium');
  expect(entropyLevel(120)).toBe('strong');
});

test('«исключить похожие» убирает Il1O0 из результата', async () => {
  const s = await testSodium();
  const o = toggleExcludeSimilar(setLength(initialOptions(), 128));
  for (let i = 0; i < 5; i++) expect(regenerate(s, o)).not.toMatch(/[Il1O0]/);
  expect(passwordCharSets(o).join('')).not.toMatch(/[Il1O0]/);
});

test('«ещё раз» даёт другой пароль заданной длины и состава', async () => {
  const s = await testSodium();
  const o = { ...initialOptions(), length: 24, symbols: false };
  const a = regenerate(s, o), b = regenerate(s, o);
  expect(a).not.toBe(b);
  expect(a).toHaveLength(24);
  expect(a).toMatch(/^[A-Za-z0-9]+$/);
});
