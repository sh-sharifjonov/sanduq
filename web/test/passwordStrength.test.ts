import { describe, expect, it } from 'vitest';
import { strengthLevel, strengthScore } from '../src/passwordStrength';

describe('passwordStrength', () => {
  it('empty is none', () => {
    expect(strengthScore('')).toBe(0);
    expect(strengthLevel('')).toBe('none');
  });
  it('short is weak whatever the alphabet', () => expect(strengthLevel('aB3$xY9!')).toBe('weak'));
  it('common words and runs are weak', () => {
    expect(strengthLevel('passwordpassword')).toBe('weak');
    expect(strengthLevel('aaaaaaaaaaaaaaaa')).toBe('weak');
    expect(strengthLevel('1234567890123456')).toBe('weak');
  });
  it('long mixed password is strong', () => expect(strengthLevel('t7#Kq!zR9v@Lm2Xw')).toBe('strong'));
  it('score grows with length', () => expect(strengthScore('t7#Kq!zR9v@Lm2Xw')).toBeGreaterThan(strengthScore('t7#Kq')));
});
