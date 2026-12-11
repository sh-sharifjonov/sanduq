import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { createSettingsStore } from '../src/store/settingsStore';
import { ExternalVaultFolder, folderLabel, type FolderFs, type VaultLocation } from '../src/sync/vaultLocation';
import { MemFs } from './helpers';

const DIR = 'content://tree/primary%3ADocuments%2FSanduq';
const PRIVATE = 'file:///docs/vault.sanduq';

/** SAF в памяти: файлы по document-URI. */
class FakeFolderFs implements FolderFs {
  available = true;
  picked: string | null = DIR;
  files = new Map<string, string>();
  broken = false;
  failWrite = false;
  async pick() { return this.picked; }
  async list(dir: string) { if (this.broken) throw new Error('permission'); return [...this.files.keys()].filter((u) => u.startsWith(dir + '/document/')); }
  async create(dir: string, name: string) { const u = `${dir}/document/primary%3ADocuments%2FSanduq%2F${name}`; this.files.set(u, ''); return u; }
  async read(u: string) { if (this.broken) throw new Error('permission'); return this.files.get(u)!; }
  async write(u: string, c: string) { if (this.broken || this.failWrite) throw new Error('permission'); this.files.set(u, c); }
  async remove(u: string) { this.files.delete(u); }
  content() { return [...this.files.values()]; }
}

function setup() {
  const fs = new MemFs();
  const folderFs = new FakeFolderFs();
  const lost: string[] = [];
  const location: VaultLocation = { folder: null, ready: Promise.resolve(), onLost: (k) => { lost.push(k); } };
  const store = new LocalVaultStore(fs, location);
  return { fs, folderFs, location, store, lost };
}

describe('место локальной копии', () => {
  test('по умолчанию — приватная папка, как раньше', async () => {
    const { fs, store } = setup();
    await store.write('v1');
    expect([...fs.files.keys()]).toEqual([PRIVATE]);
    expect(await store.read()).toBe('v1');
  });

  test('выбор папки: приватный файл переезжает, дальнейшие записи идут в папку', async () => {
    const { fs, folderFs, location, store } = setup();
    await store.write('v1');
    const settings = createSettingsStore(fs, folderFs, location);
    expect(await settings.getState().chooseLocalFolder()).toBe('ok');
    expect(folderFs.content()).toEqual(['v1']);
    expect(fs.files.has(PRIVATE)).toBe(false);
    await store.write('v2');
    expect(folderFs.content()).toEqual(['v2']);
    expect(fs.files.has(PRIVATE)).toBe(false);
    expect(await store.read()).toBe('v2');
    expect(JSON.parse(fs.files.get('file:///docs/settings.json')!).localFolderUri).toBe(DIR);
  });

  test('возврат в папку приложения: файл переносится обратно, в папке удаляется', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await store.write('v1');
    await settings.getState().chooseLocalFolder();
    expect(await settings.getState().useDefaultLocalFolder()).toBe('ok');
    expect(fs.files.get(PRIVATE)).toBe('v1');
    expect(folderFs.content()).toEqual([]);
    expect(settings.getState().localFolderUri).toBeNull();
  });

  test('перенос не прошёл (запись в папку отказала): файл на старом месте, настройка прежняя', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await store.write('v1');
    folderFs.failWrite = true;
    expect(await settings.getState().chooseLocalFolder()).toBe('error');
    expect(fs.files.get(PRIVATE)).toBe('v1');
    expect(location.folder).toBeNull();
    expect(settings.getState().localFolderUri).toBeNull();
  });

  test('отказ в системном окне — ничего не меняется', async () => {
    const { fs, folderFs, location } = setup();
    folderFs.picked = null;
    expect(await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder()).toBe('cancelled');
  });

  test('не Android: выбор папки недоступен', async () => {
    const { fs, folderFs, location } = setup();
    folderFs.available = false;
    expect(await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder()).toBe('unsupported');
  });

  test('доступ потерян при записи: данные уходят в приватную папку, настройка сбрасывается, сообщение', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await store.write('v1');
    await settings.getState().chooseLocalFolder();
    folderFs.broken = true;
    await store.write('v2');
    expect(fs.files.get(PRIVATE)).toBe('v2');
    expect(location.folder).toBeNull();
    expect(settings.getState().localFolderLost).toBe(true);
    expect(settings.getState().localFolderUri).toBeNull();
    expect(await store.read()).toBe('v2');
  });

  test('доступ потерян при чтении: читаем приватную копию, URI остаётся для повторного доступа', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await settings.getState().chooseLocalFolder();
    await store.write('v1');
    fs.files.set(PRIVATE, 'old-private');
    folderFs.broken = true;
    expect(await store.read()).toBe('old-private');
    expect(settings.getState().localFolderLost).toBe(true);
    expect(settings.getState().localFolderUri).toBe(DIR);
  });

  test('load восстанавливает папку из settings.json; до load файл не читается', async () => {
    const { fs, folderFs, location, store } = setup();
    const a = createSettingsStore(fs, folderFs, location);
    await store.write('v1');
    await a.getState().chooseLocalFolder();
    location.folder = null;
    const b = createSettingsStore(fs, folderFs, location);
    location.ready = b.getState().load();
    expect(await store.read()).toBe('v1');
    expect(location.folder).toBeInstanceOf(ExternalVaultFolder);
  });

  test('deleteVault убирает файл и в папке', async () => {
    const { fs, folderFs, location, store } = setup();
    await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder();
    await store.write('v1');
    await store.deleteVault();
    expect(folderFs.content()).toEqual([]);
    expect(await store.exists()).toBe(false);
  });

  test('folderLabel', () => {
    expect(folderLabel(DIR)).toBe('Documents/Sanduq');
  });
});
