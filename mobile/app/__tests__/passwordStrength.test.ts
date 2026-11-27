import { strengthLevel, strengthScore } from '../src/services/passwordStrength';

describe('passwordStrength', () => {
  test('пусто → none, короче 12 → weak', () => {
    expect(strengthLevel('')).toBe('none');
    expect(strengthLevel('Xy9$kLm2!')).toBe('weak');
  });
  test('повторы и частые слова слабые', () => {
    expect(strengthLevel('passwordpassword')).toBe('weak');
    expect(strengthLevel('aaaaaaaaaaaaaaaa')).toBe('weak');
  });
  test('длинный случайный — надёжный', () => {
    expect(strengthLevel('Tq7#vR2!mZ9$wL4&xN8')).toBe('strong');
    expect(strengthScore('Tq7#vR2!mZ9$wL4&xN8')).toBe(4);
  });
});
