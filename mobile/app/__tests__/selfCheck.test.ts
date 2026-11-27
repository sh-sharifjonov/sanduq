import { runSelfCheck } from '../src/dev/selfCheck';
import { testSodium } from './helpers';

test('самопроверка открывает вектор от C#', async () => {
  const r = runSelfCheck(await testSodium());
  expect(r.detail).toMatch(/записей|данные/);
  expect(r.ok).toBe(true);
  expect(r.argonMs).toBeGreaterThanOrEqual(0);
});
