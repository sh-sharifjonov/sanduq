import { CLIPBOARD_CLEAR_MS, createSecretClipboard, type ClipboardApi } from '../src/services/clipboard';

jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(), setStringAsync: jest.fn() }));

function fakeClipboard(): ClipboardApi & { value: string; sets: string[] } {
  const c = {
    value: '', sets: [] as string[],
    async get() { return c.value; },
    async set(text: string) { c.value = text; c.sets.push(text); },
  };
  return c;
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('срок очистки — 30 секунд', () => expect(CLIPBOARD_CLEAR_MS).toBe(30_000));

test('наш текст очищается через 30 с, не раньше', async () => {
  const api = fakeClipboard();
  const cb = createSecretClipboard(api);
  await cb.copy('s3cret');
  expect(api.value).toBe('s3cret');
  jest.advanceTimersByTime(29_999);
  await flush();
  expect(api.value).toBe('s3cret');
  jest.advanceTimersByTime(1);
  await flush();
  expect(api.value).toBe('');
});

test('чужой текст в буфере не трогаем', async () => {
  const api = fakeClipboard();
  const cb = createSecretClipboard(api);
  await cb.copy('s3cret');
  api.value = 'user copied something else';
  jest.advanceTimersByTime(30_000);
  await flush();
  expect(api.value).toBe('user copied something else');
  expect(api.sets).toEqual(['s3cret']);
});

test('повторное копирование перезапускает отсчёт: первый таймер не очищает новый текст раньше срока', async () => {
  const api = fakeClipboard();
  const cb = createSecretClipboard(api);
  await cb.copy('one');
  jest.advanceTimersByTime(20_000);
  await cb.copy('two');
  jest.advanceTimersByTime(20_000);   // с первого копирования 40 с, со второго 20 с
  await flush();
  expect(api.value).toBe('two');
  jest.advanceTimersByTime(10_000);
  await flush();
  expect(api.value).toBe('');
});

test('ошибка чтения буфера не выбрасывается наружу', async () => {
  const api: ClipboardApi = { get: async () => { throw new Error('no focus'); }, set: async () => undefined };
  const cb = createSecretClipboard(api);
  await cb.copy('x');
  jest.advanceTimersByTime(30_000);
  await expect(flush()).resolves.toBeUndefined();
});

describe('clearIfOurs (блокировка)', () => {
  test('очищает сразу, если в буфере наш текст, и снимает таймер', async () => {
    const api = fakeClipboard();
    const cb = createSecretClipboard(api);
    await cb.copy('s3cret');
    await cb.clearIfOurs();
    expect(api.value).toBe('');
    api.value = 'later';
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(api.value).toBe('later');   // таймер снят — ничего не затёрли
  });

  test('чужой текст не трогает', async () => {
    const api = fakeClipboard();
    const cb = createSecretClipboard(api);
    await cb.copy('s3cret');
    api.value = 'user copied something else';
    await cb.clearIfOurs();
    expect(api.value).toBe('user copied something else');
  });

  test('ничего не копировали — буфер не трогаем', async () => {
    const api = fakeClipboard();
    api.value = 'user text';
    await createSecretClipboard(api).clearIfOurs();
    expect(api.value).toBe('user text');
    expect(api.sets).toEqual([]);
  });

  test('после срока (уже очищено) повторно не пишет', async () => {
    const api = fakeClipboard();
    const cb = createSecretClipboard(api);
    await cb.copy('s3cret');
    jest.advanceTimersByTime(30_000);
    await flush();
    api.value = 'user text';
    await cb.clearIfOurs();
    expect(api.value).toBe('user text');
  });
});

describe('retryClear (возврат из фона)', () => {
  test('в фоне буфер не прочитать (Android отдаёт пустую строку): очищаем при возврате', async () => {
    const api = fakeClipboard();
    const cb = createSecretClipboard(api);
    await cb.copy('s3cret');
    const get = jest.spyOn(api, 'get').mockResolvedValueOnce('');
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(api.value).toBe('s3cret');
    get.mockRestore();
    await cb.retryClear();
    expect(api.value).toBe('');
  });

  test('пока были в фоне, скопировали другое — не трогаем; до срока возврат ничего не очищает', async () => {
    const api = fakeClipboard();
    const cb = createSecretClipboard(api);
    await cb.copy('s3cret');
    await cb.retryClear();
    expect(api.value).toBe('s3cret');
    jest.spyOn(api, 'get').mockResolvedValueOnce('');
    jest.advanceTimersByTime(30_000);
    await flush();
    api.value = 'user text';
    await cb.retryClear();
    await cb.retryClear();
    expect(api.value).toBe('user text');
  });
});
