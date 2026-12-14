import { totpView, TOTP_INVALID_TEXT } from '../src/services/totpView';

const RFC = 'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';   // RFC 6238, секрет «12345678901234567890»

describe('totpView', () => {
  test('пусто → none', () => expect(totpView('', 0)).toEqual({ state: 'none' }));

  test('нераспознанное → invalid, без исключения', () => {
    expect(totpView('otpauth://hotp/x?secret=ABC', 0)).toEqual({ state: 'invalid' });
    expect(totpView('мусор', 0)).toEqual({ state: 'invalid' });
    expect(TOTP_INVALID_TEXT).toBe('TOTP не распознан');
  });

  test('код по RFC 6238 и секунды до смены', () => {
    expect(totpView(RFC, 59_000)).toMatchObject({ state: 'ok', code: '287082', grouped: '287 082', secondsRemaining: 1, period: 30 });
    expect(totpView(RFC, 60_000)).toMatchObject({ state: 'ok', secondsRemaining: 30 });
  });

  test('8 цифр группируются по 4', () => {
    expect(totpView(`${RFC}&digits=8`, 59_000)).toMatchObject({ code: '94287082', grouped: '9428 7082' });
  });
});
