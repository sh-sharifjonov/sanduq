import { URL as DeviceURL } from 'whatwg-url-minimum';
import type { VaultEntry } from '../../../packages/core/src/sanduq';
import { matchesSite } from '../../../packages/core/src/siteMatch';
import { canFill, choicesFor, confirmText, targetOf, type AutofillRequest } from '../src/autofill/model';

const request = (r: Partial<AutofillRequest> = {}): AutofillRequest =>
  ({ requestId: 'r1', packageName: 'com.android.chrome', webDomain: 'github.com', webScheme: 'https', hasUsername: true, hasPassword: true, hasCode: false, ...r });
const entry = (title: string, url: string): VaultEntry => ({ id: title, title, url, username: 'me', password: 'x' }) as VaultEntry;
const titles = (r: AutofillRequest, entries: VaultEntry[]) => {
  const c = choicesFor(entries, targetOf(r));
  return { matching: c.matching.map((e) => e.title), others: c.others.map((e) => e.title) };
};

// На телефоне URL — не Node, а whatwg-url-minimum из Expo: правила ADR 0011 должны работать и на нём.
describe('matchesSite на URL из Expo', () => {
  const node = globalThis.URL;
  beforeAll(() => { globalThis.URL = DeviceURL as never; });
  afterAll(() => { globalThis.URL = node; });

  test.each([
    ['https://github.com/login', 'https://github.com', true],
    ['github.com', 'https://github.com', true],
    ['https://www.github.com', 'https://gist.github.com', true],
    ['http://old.example', 'https://old.example', true],
    ['http://192.168.1.1', 'http://192.168.1.1', true],
    ['https://github.com', 'https://github.com.evil.com', false],
    ['https://github.com', 'https://evilgithub.com', false],
    ['https://accounts.example.com', 'https://example.com', false],
    ['https://github.com', 'http://github.com', false],
    ['https://github.com:8443', 'https://github.com', false],
    ['com', 'https://evil.com', false],
    ['', 'https://github.com', false],
    ['javascript:alert(1)', 'https://github.com', false],
    ['not a url', 'https://github.com', false],
  ])('%s — %s: %s', (saved, page, fits) => expect(matchesSite(saved, page)).toBe(fits));
});

describe('куда заполняем', () => {
  test('сайт — только с именем хоста; без схемы считаем http', () => {
    expect(targetOf(request())).toEqual({ kind: 'site', origin: 'https://github.com' });
    expect(targetOf(request({ webDomain: 'GitHub.com', webScheme: null }))).toEqual({ kind: 'site', origin: 'http://github.com' });
    expect(targetOf(request({ webScheme: 'javascript' }))).toEqual({ kind: 'site', origin: 'http://github.com' });
  });

  test.each([null, undefined, '', 'github.com@evil.com', 'github.com/evil', 'evil.com#github.com', 'a b', 'evil.com\\@github.com', 'h:443'])(
    'адрес %p не показываем как сайт', (webDomain) =>
      expect(targetOf(request({ webDomain }))).toEqual({ kind: 'app', packageName: 'com.android.chrome' }));
});

describe('что предлагаем', () => {
  const entries = [entry('Банк', 'https://bank.example'), entry('GitHub', 'https://github.com'), entry('Без адреса', '')];

  test('сайт: подходящие отдельно, остальные ниже', () => {
    expect(titles(request(), entries)).toEqual({ matching: ['GitHub'], others: ['Банк', 'Без адреса'] });
    expect(titles(request({ webDomain: 'github.com.evil.com' }), entries).matching).toEqual([]);
  });

  test('схема не сообщена: запись https не считается подходящей', () => {
    expect(titles(request({ webScheme: null }), entries).matching).toEqual([]);
  });

  test('приложение: подходящих нет, даже если имя пакета похоже на сайт записи', () => {
    expect(titles(request({ packageName: 'com.github.android', webDomain: null }), entries).matching).toEqual([]);
  });

  test('вопрос называет и запись, и получателя', () => {
    const e = entries[1]!;
    expect(confirmText(e, { kind: 'site', origin: 'https://evil.com' })).toMatch(/https:\/\/github\.com.*https:\/\/evil\.com/);
    expect(confirmText(e, { kind: 'app', packageName: 'com.evil' })).toMatch(/com\.evil/);
  });

  test('пустая для этих полей запись', () => {
    const e = { ...entries[1]!, password: '' };
    expect(canFill(e, request({ hasUsername: false }))).toBe(false);
    expect(canFill(e, request())).toBe(true);
  });
});
