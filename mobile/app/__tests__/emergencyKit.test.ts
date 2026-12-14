import { codeGroups, lastGroupMatches } from '../src/services/emergencyKit';

const CODE = 'ABCDE-FGHJK-MNPQR-STVWX-YZ012';

test('группы и последняя группа', () => {
  expect(codeGroups(CODE)).toEqual(['ABCDE', 'FGHJK', 'MNPQR', 'STVWX', 'YZ012']);
  expect(lastGroupMatches(CODE, 'YZ012')).toBe(true);
  expect(lastGroupMatches(CODE, ' yz012 ')).toBe(true);
  expect(lastGroupMatches(CODE, 'yz-012')).toBe(true);
});

test('похожие символы как при вводе кода: O → 0, I/L → 1', () => {
  expect(lastGroupMatches('ABCDE-FGHJK-MNPQR-STVWX-YZ01Z', 'YZOIZ')).toBe(true);
  expect(lastGroupMatches('ABCDE-FGHJK-MNPQR-STVWX-YZ01Z', 'YZOLZ')).toBe(true);
});

test('не та группа, пусто, чужая группа — нет', () => {
  expect(lastGroupMatches(CODE, '')).toBe(false);
  expect(lastGroupMatches(CODE, 'YZ013')).toBe(false);
  expect(lastGroupMatches(CODE, 'STVWX')).toBe(false);
  expect(lastGroupMatches(CODE, 'Z012')).toBe(false);
});
