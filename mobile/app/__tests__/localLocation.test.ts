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
  const location: VaultLocation = { folder: null, ready: Promise.resolve(), onLost: () => { lost.push('lost'); } };
  const store = new LocalVaultStore(fs, location);
  return { fs, folderFs, location, store, lost };
}


const VAULT = JSON.stringify({ format: 'sanduq', version: 1 });

describe('зеркало локальной копии', () => {
  test('по умолчанию — только приватная папка, как раньше', async () => {
    const { fs, store } = setup();
    await store.write('v1');
    expect([...fs.files.keys()]).toEqual([PRIVATE]);
    expect(await store.read()).toBe('v1');
  });

  test('выбор папки: приватный файл остаётся источником, каждое сохранение зеркалится', async () => {
    const { fs, folderFs, location, store } = setup();
    await store.write('v1');
    const settings = createSettingsStore(fs, folderFs, location);
    expect(await settings.getState().chooseLocalFolder()).toBe('ok');
    expect(folderFs.content()).toEqual(['v1']);
    await store.write('v2');
    expect(fs.files.get(PRIVATE)).toBe('v2');
    expect(folderFs.content()).toEqual(['v2']);
    expect(JSON.parse(fs.files.get('file:///docs/settings.json')!).localFolderUri).toBe(DIR);
  });

  test('существующий файл переиспользуется, второй (1) не создаётся', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await settings.getState().chooseLocalFolder();
    await store.write('v1');
    await store.write('v2');
    await store.write('v3');
    expect(folderFs.files.size).toBe(1);
  });

  test('обрыв записи в зеркало не портит источник и не роняет сохранение', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await settings.getState().chooseLocalFolder();
    await store.write('v1');
    folderFs.failWrite = true;
    await store.write('v2');
    expect(fs.files.get(PRIVATE)).toBe('v2');
    expect(await store.read()).toBe('v2');
    expect(settings.getState().localFolderLost).toBe(true);
  });

  test('доступ к папке потерян: сообщение, приватная копия цела, URI остаётся', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await settings.getState().chooseLocalFolder();
    folderFs.broken = true;
    await store.write('v1');
    expect(fs.files.get(PRIVATE)).toBe('v1');
    expect(settings.getState().localFolderLost).toBe(true);
    expect(settings.getState().localFolderUri).toBe(DIR);
  });

  test('смена папки: новая проверена, старый файл удалён; не вышло — старое зеркало на месте', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await store.write('v1');
    await settings.getState().chooseLocalFolder();
    const other = new FakeFolderFs();
    await store.switchMirror(new ExternalVaultFolder(other, 'content://tree/other'));
    expect(other.content()).toEqual(['v1']);
    expect(folderFs.content()).toEqual([]);
    other.failWrite = true;
    await expect(store.switchMirror(new ExternalVaultFolder(folderFs, DIR))).resolves.toBeUndefined();
    const bad = new FakeFolderFs();
    bad.failWrite = true;
    await expect(store.switchMirror(new ExternalVaultFolder(bad, 'content://tree/bad'))).rejects.toThrow();
    expect(location.folder?.dirUri).toBe(DIR);
    expect(fs.files.get(PRIVATE)).toBe('v1');
  });

  test('выбор папки без приватной копии: файл Sanduq из папки принимается', async () => {
    const { fs, folderFs, location, store } = setup();
    folderFs.files.set(`${DIR}/document/primary%3ADocuments%2FSanduq%2Fvault.sanduq`, VAULT);
    expect(await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder()).toBe('imported');
    expect(await store.read()).toBe(VAULT);
  });

  test('импорт: чужой/испорченный файл не принимается; есть приватная копия — папка её не заменяет', async () => {
    const { fs, folderFs, location, store } = setup();
    const file = `${DIR}/document/primary%3ADocuments%2FSanduq%2Fvault.sanduq`;
    folderFs.files.set(file, '{"format":"other"}');
    const settings = createSettingsStore(fs, folderFs, location);
    expect(await settings.getState().chooseLocalFolder()).toBe('invalid');
    expect(await store.exists()).toBe(false);
    expect(location.folder).toBeNull();
    folderFs.files.set(file, VAULT);
    await store.write('mine');
    expect(await settings.getState().chooseLocalFolder()).toBe('ok');
    expect(await store.read()).toBe('mine');
  });

  test('отказ в системном окне и не Android — ничего не меняется', async () => {
    const { fs, folderFs, location } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    folderFs.picked = null;
    expect(await settings.getState().chooseLocalFolder()).toBe('cancelled');
    folderFs.available = false;
    expect(await settings.getState().chooseLocalFolder()).toBe('unsupported');
  });

  test('load восстанавливает папку из settings.json', async () => {
    const { fs, folderFs, location, store } = setup();
    await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder();
    location.folder = null;
    location.ready = createSettingsStore(fs, folderFs, location).getState().load();
    await store.write('v1');
    expect(folderFs.content()).toEqual(['v1']);
  });

  test('deleteVault убирает и приватный файл, и зеркало', async () => {
    const { fs, folderFs, location, store } = setup();
    await createSettingsStore(fs, folderFs, location).getState().chooseLocalFolder();
    await store.write('v1');
    await store.deleteVault();
    expect(folderFs.content()).toEqual([]);
    expect(await store.exists()).toBe(false);
  });

  test('«не дублировать»: зеркало удалено, приватная копия на месте', async () => {
    const { fs, folderFs, location, store } = setup();
    const settings = createSettingsStore(fs, folderFs, location);
    await settings.getState().chooseLocalFolder();
    await store.write('v1');
    expect(await settings.getState().useDefaultLocalFolder()).toBe('ok');
    expect(folderFs.content()).toEqual([]);
    expect(fs.files.get(PRIVATE)).toBe('v1');
  });

  test('folderLabel', () => {
    expect(folderLabel(DIR)).toBe('Documents/Sanduq');
  });
});
