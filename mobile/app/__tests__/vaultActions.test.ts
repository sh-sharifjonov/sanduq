import { Vault, type KdfParams } from '../../../packages/core/src/sanduq';
import {
  createVaultStore, LOCKED_TEXT, SAVE_FAILED_TEXT, INVALID_VALUE_TEXT, type VaultStoreDeps,
} from '../src/store/vaultStore';
import { buildListView, pathLabel, ROOT_LABEL } from '../src/services/vaultView';
import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const PW = 'correct horse battery staple';

async function setup() {
  const fs = new MemFs();
  const files = new LocalVaultStore(fs);
  const sodium = await testSodium();
  const deps: VaultStoreDeps = { sodium: async () => sodium, files, kdf: FAST_KDF, yieldToUi: async () => undefined };
  const store = createVaultStore(deps);
  expect((await store.getState().createVault(PW, PW, true)).ok).toBe(true);
  const reopen = async () => Vault.open(sodium, (await files.read())!, PW);
  return { fs, files, store, sodium, reopen };
}

function ok<T>(r: { ok: boolean; value?: T }): T {
  expect(r.ok).toBe(true);
  return r.value as T;
}

describe('правки записей сохраняются на диск', () => {
  test('add → update → delete: каждый шаг виден в файле и увеличивает rev', async () => {
    const { store, reopen } = await setup();
    const rev0 = store.getState().rev;
    const e = ok(await store.getState().addEntry({ title: 'GitHub', username: 'u', password: 'p1' }));
    expect(store.getState().rev).toBeGreaterThan(rev0);
    expect((await reopen()).find(e.id)?.title).toBe('GitHub');

    ok(await store.getState().updateEntry({ ...e, title: 'GitHub 2', password: 'p2' }));
    const after = (await reopen()).find(e.id)!;
    expect([after.title, after.password]).toEqual(['GitHub 2', 'p2']);

    ok(await store.getState().deleteEntry(e.id));
    expect((await reopen()).find(e.id)).toBeUndefined();
  });

  test('trash → restore → emptyTrash: каждый шаг виден в файле (ADR 0013)', async () => {
    const { store, reopen } = await setup();
    const e = ok(await store.getState().addEntry({ title: 'GitHub', password: 'p1' }));
    ok(await store.getState().trashEntry(e.id));
    expect((await reopen()).trashList.map((x) => x.password)).toEqual(['p1']);
    ok(await store.getState().restoreEntry(e.id));
    expect((await reopen()).find(e.id)?.password).toBe('p1');
    ok(await store.getState().trashEntry(e.id));
    ok(await store.getState().emptyTrash());
    expect((await reopen()).allEntries).toMatchObject([{ id: e.id, password: '', deleted: true }]);
  });

  test('moveEntry переносит запись в папку и обратно в корень', async () => {
    const { store, reopen } = await setup();
    const f = ok(await store.getState().addFolder('Работа'));
    const e = ok(await store.getState().addEntry({ title: 'A' }));
    ok(await store.getState().moveEntry(e.id, f.id));
    expect((await reopen()).find(e.id)!.folderId).toBe(f.id);
    ok(await store.getState().moveEntry(e.id, ''));
    expect((await reopen()).find(e.id)!.folderId).toBe('');
  });

  test('запись в несуществующую папку — ошибка без исключения, текст без данных', async () => {
    const { store } = await setup();
    const r = await store.getState().addEntry({ title: 'secret-title', folderId: '00000000-0000-4000-8000-000000000000' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toContain('secret-title');
  });

  test('недопустимое значение (RangeError ядра) — понятное сообщение', async () => {
    const { store } = await setup();
    const r = await store.getState().addFolder('a/b'); // имя папки с «/» — RangeError ядра
    expect(r).toEqual({ ok: false, message: INVALID_VALUE_TEXT });
  });

  test('сбой записи на диск — сообщение, vault остаётся в памяти', async () => {
    const { store, fs } = await setup();
    fs.failWrite = true;
    const r = await store.getState().addEntry({ title: 'A' });
    expect(r).toEqual({ ok: false, message: SAVE_FAILED_TEXT });
    expect(store.getState().vault!.entriesList).toHaveLength(1);
    fs.failWrite = false;
    ok(await store.getState().addEntry({ title: 'B' }));   // следующая правка сохраняет и прошлую
  });
});

describe('папки', () => {
  test('создать, переименовать, вложить, удалить: содержимое переезжает к родителю', async () => {
    const { store, reopen } = await setup();
    const work = ok(await store.getState().addFolder('Работа'));
    const dev = ok(await store.getState().addFolder('Разработка', work.id));
    const e = ok(await store.getState().addEntry({ title: 'GH', folderId: dev.id }));
    ok(await store.getState().renameFolder(work.id, 'Офис'));

    const v = store.getState().vault!;
    expect(pathLabel(v, dev.id)).toBe('Офис › Разработка');
    ok(await store.getState().deleteFolder(dev.id));
    expect(v.entriesIn(work.id, false).map((x) => x.id)).toEqual([e.id]);   // переехала к «Офис»
    const view = buildListView(v, dev.id, '');
    expect(view).toBeNull();                                  // удалённой папки больше нет
    expect(pathLabel(await reopen(), e.folderId)).toBe('Офис');
  });

  test('имя с «/» отвергается; пустое тоже', async () => {
    const { store } = await setup();
    expect((await store.getState().addFolder('a/b')).ok).toBe(false);
    expect((await store.getState().addFolder('  ')).ok).toBe(false);
  });

  test('подпапки со счётчиком записей в представлении', async () => {
    const { store } = await setup();
    const f = ok(await store.getState().addFolder('Банки'));
    const g = ok(await store.getState().addFolder('Карты', f.id));
    await store.getState().addEntry({ title: 'A', folderId: f.id });
    await store.getState().addEntry({ title: 'B', folderId: g.id });
    await store.getState().addEntry({ title: 'C' });
    const root = buildListView(store.getState().vault!, '', '')!;
    expect(root.subfolders.map((n) => [n.folder.name, n.totalEntryCount])).toEqual([['Банки', 2]]);
    expect(root.entries.map((e) => e.title)).toEqual(['C']);
    const inner = buildListView(store.getState().vault!, f.id, '')!;
    expect(inner.title).toBe('Банки');
    expect(inner.parentName).toBe(ROOT_LABEL);
    expect(inner.subfolders.map((n) => n.folder.name)).toEqual(['Карты']);
    expect(buildListView(store.getState().vault!, g.id, '')!.parentName).toBe('Банки');
  });
});

describe('поиск', () => {
  test('поиск идёт по всему хранилищу, а не по папке', async () => {
    const { store } = await setup();
    const f = ok(await store.getState().addFolder('Работа'));
    await store.getState().addEntry({ title: 'GitHub', folderId: f.id });
    await store.getState().addEntry({ title: 'Gitea' });
    await store.getState().addEntry({ title: 'Bank' });
    const v = store.getState().vault!;
    expect(buildListView(v, f.id, 'git')!.entries.map((e) => e.title).sort()).toEqual(['GitHub', 'Gitea']);
    expect(buildListView(v, '', 'git')!.searching).toBe(true);
  });

  test('теги не ищутся (ADR 0008, решение 9)', async () => {
    const { store } = await setup();
    await store.getState().addEntry({ title: 'S1' });
    expect(buildListView(store.getState().vault!, '', 'ssh')!.entries).toEqual([]);
  });

  test('путь к папке записи для результатов поиска', async () => {
    const { store } = await setup();
    const f = ok(await store.getState().addFolder('Работа'));
    expect(pathLabel(store.getState().vault!, f.id)).toBe('Работа');
    expect(pathLabel(store.getState().vault!, '')).toBe(ROOT_LABEL);
  });
});

describe('блокировка', () => {
  test('lock очищает store и vault; правки после блокировки отклоняются', async () => {
    const { store } = await setup();
    const v = store.getState().vault!;
    store.getState().lock();
    expect(store.getState().vault).toBeNull();
    expect(v.isLocked).toBe(true);
    expect(await store.getState().addEntry({ title: 'A' })).toEqual({ ok: false, message: LOCKED_TEXT });
    expect(store.getState().rev).toBe(0);
  });
});
