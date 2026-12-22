import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import { MAX_RECENTS, RECENTS_FILE_NAME, createRecentsStore, parseRecents, pushRecent } from '../src/store/recentsStore';
import { FAVORITES_FILE_NAME, createFavoritesStore, parseFavorites, toggleFavorite } from '../src/store/favoritesStore';
import { buildHomeView, isLeftSwipeStart, isSwipeCommit, listRows, recordsWord, resolveRecents, sectionLetterOf } from '../src/services/homeModel';
import { MemFs, testSodium } from './helpers';

describe('недавние: чистые функции', () => {
  test('pushRecent: свежий первым, без дублей, не больше 8', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    const many = Array.from({ length: 12 }, (_, i) => `id${i}`).reduce<string[]>((acc, id) => pushRecent(acc, id), []);
    expect(many).toHaveLength(MAX_RECENTS);
    expect(many[0]).toBe('id11');
  });

  test('parseRecents: мусор и не-строки отбрасываются', () => {
    expect(parseRecents('not json')).toEqual([]);
    expect(parseRecents('{"a":1}')).toEqual([]);
    expect(parseRecents('["a", 5, null, "", "b"]')).toEqual(['a', 'b']);
  });
});

describe('недавние: хранилище в локальном файле', () => {
  const PATH = 'file:///docs/' + RECENTS_FILE_NAME;

  test('touch сохраняет только id и переживает перезапуск', async () => {
    const fs = new MemFs();
    const store = createRecentsStore(fs);
    await store.getState().touch('one');
    await store.getState().touch('two');
    await store.getState().touch('one');
    expect(JSON.parse(await fs.read(PATH))).toEqual(['one', 'two']);
    const again = createRecentsStore(fs);
    await again.getState().load();
    expect(again.getState().ids).toEqual(['one', 'two']);
  });

  test('испорченный файл — пустой список, сбой записи не бросает', async () => {
    const fs = new MemFs();
    await fs.write(PATH, '{broken');
    const store = createRecentsStore(fs);
    await store.getState().load();
    expect(store.getState().ids).toEqual([]);
    jest.spyOn(fs, 'write').mockRejectedValue(new Error('disk'));
    await expect(store.getState().touch('x')).resolves.toBeUndefined();
    expect(store.getState().ids).toEqual(['x']);
  });
});

describe('модель главной', () => {
  const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
  let vault: Vault;
  beforeEach(async () => { vault = Vault.create(await testSodium(), 'correct horse battery staple', KDF); });

  test('resolveRecents пропускает удалённые и неизвестные id, сохраняя порядок', () => {
    const a = vault.add({ title: 'A' });
    const b = vault.add({ title: 'B' });
    const c = vault.add({ title: 'C' });
    vault.delete(b.id);
    expect(resolveRecents(vault, [c.id, b.id, 'unknown', a.id]).map((e) => e.title)).toEqual(['C', 'A']);
  });

  test('buildHomeView: счётчики, ряды чипов, фильтр с вложенностью, сброс удалённой папки, поиск', () => {
    const work = vault.addFolder('Работа');
    const dev = vault.addFolder('Dev', work.id);
    vault.add({ title: 'Zed', folderId: dev.id });
    vault.add({ title: 'Alpha', folderId: work.id });
    vault.add({ title: 'Бета' });
    const all = buildHomeView(vault, '', '');
    expect(all.total).toBe(3);
    expect(all.chipRows).toHaveLength(1);
    expect(all.chipRows[0]).toEqual([{ id: work.id, name: 'Работа', count: 2 }]);
    const inWork = buildHomeView(vault, work.id, '');
    expect(inWork.chipRows).toHaveLength(2);
    expect(inWork.entryCount).toBe(2);
    expect(buildHomeView(vault, dev.id, '').selectedPath).toEqual([work.id, dev.id]);
    expect(buildHomeView(vault, 'gone', '').folderId).toBe('');
    const found = buildHomeView(vault, dev.id, 'бета');
    expect(found.searching).toBe(true);
    expect(found.entryCount).toBe(1);
  });

  test('listRows: буквы-группы A–Z и границы групп', () => {
    const e = ['Beta', 'alpha', 'Apple'].map((title) => vault.add({ title }));
    const rows = listRows(e, false);
    expect(rows.map((r) => (r.kind === 'letter' ? r.letter : r.entry.title))).toEqual(['A', 'alpha', 'Apple', 'B', 'Beta']);
  });

  test('listRows: Е и Ё — один раздел «Е», без повторов буквенных заголовков', () => {
    const e = ['Еда', 'Ёж', 'Ель', 'Ёлка', 'Дом'].map((title) => vault.add({ title }));
    const rows = listRows(e, false);
    const letters = rows.filter((r) => r.kind === 'letter').map((r) => (r.kind === 'letter' ? r.letter : ''));
    expect(letters).toEqual(['Д', 'Е']);
    expect(sectionLetterOf('ёлка')).toBe('Е');
    expect(sectionLetterOf('Еда')).toBe('Е');
    const titles = rows.filter((r) => r.kind === 'entry').map((r) => (r.kind === 'entry' ? r.entry.title : ''));
    // Внутри «Е» — обычный ru-collation с Е=Ё по первой букве: Еда, Ёж, Ёлка, Ель.
    expect(titles).toEqual(['Дом', 'Еда', 'Ёж', 'Ёлка', 'Ель']);
  });

  test('buildHomeView: чип ★ показывает только избранные', () => {
    const a = vault.add({ title: 'Alpha' });
    const b = vault.add({ title: 'Beta' });
    const all = buildHomeView(vault, '', '', { ids: [b.id], only: true });
    expect(all.favoritesOnly).toBe(true);
    expect(all.rows.filter((r) => r.kind === 'entry').map((r) => (r.kind === 'entry' ? r.entry.title : ''))).toEqual(['Beta']);
    const off = buildHomeView(vault, '', '', { ids: [b.id], only: false });
    expect(off.favoritesOnly).toBe(false);
    expect(off.entryCount).toBeGreaterThanOrEqual(2);
    expect(a.id).toBeTruthy();
  });

  test('избранное: toggle добавляет/убирает, мусор — пусто', () => {
    expect(toggleFavorite([], 'a')).toEqual(['a']);
    expect(toggleFavorite(['a', 'b'], 'a')).toEqual(['b']);
    expect(parseFavorites('nope')).toEqual([]);
    expect(parseFavorites('["x", 1, "y"]')).toEqual(['x', 'y']);
  });

  test('избранное: хранилище в локальном файле', async () => {
    const fs = new MemFs();
    const store = createFavoritesStore(fs);
    await store.getState().toggle('one');
    await store.getState().toggle('two');
    await store.getState().toggle('one');
    expect(JSON.parse(await fs.read('file:///docs/' + FAVORITES_FILE_NAME))).toEqual(['two']);
    const again = createFavoritesStore(fs);
    await again.getState().load();
    expect(again.getState().ids).toEqual(['two']);
  });

  test('жест свайпа: только явно горизонтальный влево', () => {
    expect(isLeftSwipeStart(-30, 5)).toBe(true);
    expect(isLeftSwipeStart(-30, 25)).toBe(false);
    expect(isLeftSwipeStart(30, 0)).toBe(false);
    expect(isSwipeCommit(-80)).toBe(true);
    expect(isSwipeCommit(-20)).toBe(false);
  });
});

describe('склонение «запись» в сводке главной', () => {
  test('1 запись, 2–4 записи, 5+ и 11–14 записей, 21 запись', () => {
    const word = [1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 121, 0].map(recordsWord);
    expect(word).toEqual(['запись', 'записи', 'записи', 'записей', 'записей', 'записей', 'записей', 'запись', 'записи', 'записей', 'запись', 'записей', 'запись', 'записей']);
  });
});
