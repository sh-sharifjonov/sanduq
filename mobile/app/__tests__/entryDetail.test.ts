import { modifiedLabel, webUrl } from '../src/services/entryDetail';

describe('webUrl', () => {
  test.each([
    ['https://github.com', 'https://github.com'],
    ['  http://a.io/x?y=1 ', 'http://a.io/x?y=1'],
    ['github.com', 'https://github.com'],
    ['example.com/login', 'https://example.com/login'],
    ['localhost:8080', 'https://localhost:8080'],
    ['mail.local:8443/x', 'https://mail.local:8443/x'],
  ])('%s → %s', (raw, expected) => expect(webUrl(raw)).toBe(expected));

  test.each(['', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.org', 'intent://x#Intent;end', '//evil.com', 'my bank', 'bank', 'https:', 'http://'])(
    '%j не открываем', (raw) => expect(webUrl(raw)).toBeNull());
});

describe('modifiedLabel', () => {
  test('формат дд.мм.гггг чч:мм', () => {
    const d = new Date(2026, 10, 26, 14, 5);
    expect(modifiedLabel(d.getTime())).toBe('Изменено 26.11.2026 14:05');
  });
  test('мусор → пусто', () => expect(modifiedLabel(Number.NaN)).toBe(''));
});
