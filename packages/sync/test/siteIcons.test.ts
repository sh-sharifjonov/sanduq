import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vault, type Sodium } from '../../core/src/sanduq';
import { ICON_ENDPOINT, fetchSiteIcon, refreshIcons } from '../src/siteIcons';
import { sodiumReady } from './syncHelpers';

const vectors = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'test-vectors', 'icons.json'), 'utf8')) as { icons: { icon: string }[] };
const PNG = new Uint8Array(Buffer.from(vectors.icons[0]!.icon, 'base64'));
const answer = (status: number, body: Uint8Array = PNG) =>
  ({ status, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) }) as unknown as Response;

describe('fetchSiteIcon', () => {
  test('отправляет только имя сайта: без cookie, Referer и редиректов', async () => {
    const calls: [string, RequestInit][] = [];
    const png = await fetchSiteIcon('a.com', async (url, init) => { calls.push([url, init]); return answer(200); });
    expect(png).toEqual(PNG);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]![0]);
    expect(url.origin + url.pathname).toBe(ICON_ENDPOINT);
    expect(url.searchParams.get('url')).toBe('https://a.com');
    expect(calls[0]![1]).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  });

  test('404 и большая картинка — иконки нет; прочие ответы — сбой', async () => {
    expect(await fetchSiteIcon('a.com', async () => answer(404))).toBeNull();
    expect(await fetchSiteIcon('a.com', async () => answer(200, new Uint8Array(5000)))).toBeNull();
    await expect(fetchSiteIcon('a.com', async () => answer(429))).rejects.toThrow();
  });

  test.each(['', 'localhost', '192.168.0.1', 'nas.local', 'https://a.com', 'a.com/path', 'A.com'])('«%s» не уходит в сеть', async (host) => {
    const fetchFn = jest.fn();
    await expect(fetchSiteIcon(host, fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('refreshIcons', () => {
  let s: Sodium;
  beforeAll(async () => { s = await sodiumReady(); });
  const vaultWith = (...urls: string[]) => {
    const v = Vault.create(s, 'пароль-1', { ops: 1, mem: 8 * 1024 * 1024 });
    for (const url of urls) v.add({ title: url, url });
    return v;
  };
  const withIcon = (v: Vault) => v.entriesList.filter((e) => e.icon !== '').length;

  test('один запрос на сайт, второй проход ничего не спрашивает', async () => {
    const v = vaultWith('https://a.com/1', 'https://a.com/2', 'https://b.com', 'https://10.0.0.1', '');
    const load = jest.fn(async (host: string) => (host === 'b.com' ? null : PNG));
    expect(await refreshIcons(v, load, () => true)).toBe(true);
    expect(load.mock.calls.map((c) => c[0]).sort()).toEqual(['a.com', 'b.com']);
    expect(withIcon(v)).toBe(2);
    expect(await refreshIcons(v, load, () => true)).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });

  test('выключено — ни одного запроса', async () => {
    const load = jest.fn(async () => PNG);
    expect(await refreshIcons(vaultWith('https://a.com'), load, () => false)).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  test('нет сети — останавливается и ничего не помечает: в следующий раз спросит снова', async () => {
    const v = vaultWith(...Array.from({ length: 50 }, (_, i) => `https://s${i}.com`));
    const load = jest.fn(async (): Promise<Uint8Array | null> => { throw new Error('offline'); });
    expect(await refreshIcons(v, load, () => true)).toBe(false);
    expect(load.mock.calls.length).toBeLessThan(10);
    load.mockImplementation(async () => PNG);
    expect(await refreshIcons(v, load, () => true)).toBe(true);
    expect(withIcon(v)).toBe(50);
  });

  test('блокировка во время загрузки: в запертое хранилище не пишем', async () => {
    const v = vaultWith('https://a.com', 'https://b.com');
    expect(await refreshIcons(v, async () => { v.lock(); return PNG; }, () => true)).toBe(false);
    expect(v.allEntries).toEqual([]);
  });

  test('запись, добавленная во время загрузки, тоже получает иконку; параллельный вызов — пустой', async () => {
    const v = vaultWith('https://a.com');
    const first = refreshIcons(v, async (host) => { if (host === 'a.com') v.add({ title: 'b', url: 'https://b.com' }); return PNG; }, () => true);
    expect(await refreshIcons(v, async () => PNG, () => true)).toBe(false);
    await first;
    expect(withIcon(v)).toBe(2);
  });
});
