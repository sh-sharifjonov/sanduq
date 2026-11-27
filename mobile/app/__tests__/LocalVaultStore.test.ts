import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { MemFs } from './helpers';

const PATH = 'file:///docs/vault.sanduq';

describe('LocalVaultStore', () => {
  test('путь — documentDirectory/vault.sanduq; без файла read() = null', async () => {
    const store = new LocalVaultStore(new MemFs());
    expect(store.path).toBe(PATH);
    expect(await store.exists()).toBe(false);
    expect(await store.read()).toBeNull();
  });

  test('write пишет в tmp и переносит на место; tmp не остаётся', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.write('v1');
    expect(fs.moveCalls).toEqual([[PATH + '.tmp', PATH]]);
    expect([...fs.files.keys()]).toEqual([PATH]);
    expect(await store.read()).toBe('v1');
  });

  test('перезапись заменяет содержимое', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.write('v1');
    await store.write('v2');
    expect(await store.read()).toBe('v2');
    expect(fs.files.size).toBe(1);
  });

  test('платформа без замены при move: старый файл убирается и перенос повторяется', async () => {
    const fs = new MemFs();
    fs.moveFailsIfTargetExists = true;
    const store = new LocalVaultStore(fs);
    await store.write('v1');
    await store.write('v2');
    expect(await store.read()).toBe('v2');
    expect(fs.files.size).toBe(1);
  });

  test('сбой записи tmp не трогает прежний файл', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.write('v1');
    fs.failWrite = true;
    await expect(store.write('v2')).rejects.toThrow('disk full');
    fs.failWrite = false;
    expect(await store.read()).toBe('v1');
  });

  test('сбой после удаления старого: полностью записанный tmp подбирается при чтении', async () => {
    const fs = new MemFs();
    fs.files.set(PATH + '.tmp', 'fresh');   // основного файла нет
    expect(await new LocalVaultStore(fs).read()).toBe('fresh');
    expect(fs.files.has(PATH)).toBe(true);
  });

  test('delete убирает файл и tmp', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.write('v1');
    fs.files.set(PATH + '.tmp', 'x');
    await store.delete();
    expect(fs.files.size).toBe(0);
  });
});
