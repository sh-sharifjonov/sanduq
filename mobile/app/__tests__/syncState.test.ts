import { LocalVaultStore } from '../src/sync/LocalVaultStore';
import { EMPTY_SYNC_STATE, type SyncState } from '../../../packages/sync/src/syncTypes';
import { MemFs } from './helpers';

const STATE_PATH = 'file:///docs/sync-state.json';
const STATE: SyncState = { remoteFileId: '1AbC', lastSyncedVersion: 42, lastSyncedAt: '2026-11-26T09:00:00.000Z', dirty: true };

describe('sync-state.json', () => {
  test('нет файла — пустое состояние', async () => {
    expect(await new LocalVaultStore(new MemFs()).readState()).toEqual(EMPTY_SYNC_STATE);
  });

  test('запись и чтение; формат — как в SYNC.md; tmp не остаётся', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.writeState(STATE);
    expect(JSON.parse(fs.files.get(STATE_PATH)!)).toEqual(STATE);
    expect([...fs.files.keys()]).toEqual([STATE_PATH]);
    expect(await store.readState()).toEqual(STATE);
  });

  test('отметка ротации переживает перезапуск (иначе ревизии Drive не удалятся)', async () => {
    const store = new LocalVaultStore(new MemFs());
    await store.writeState({ ...STATE, rotation: { uploadedAt: null, purge: true } });
    expect((await store.readState()).rotation).toEqual({ uploadedAt: null, purge: true });
    await store.writeState({ ...STATE, rotation: { uploadedAt: 1_700_000_000_000, purge: false } });
    expect((await store.readState()).rotation).toEqual({ uploadedAt: 1_700_000_000_000, purge: false });
  });

  test('перезапись, в том числе на платформе без замены при move', async () => {
    const fs = new MemFs();
    fs.moveFailsIfTargetExists = true;
    const store = new LocalVaultStore(fs);
    await store.writeState(STATE);
    await store.writeState({ ...STATE, dirty: false });
    expect((await store.readState()).dirty).toBe(false);
    expect(fs.files.size).toBe(1);
  });

  test.each(['{not json', '[]', 'null', '"x"'])('испорченный файл (%s) — пустое состояние', async (raw) => {
    const fs = new MemFs();
    fs.files.set(STATE_PATH, raw);
    expect(await new LocalVaultStore(fs).readState()).toEqual(EMPTY_SYNC_STATE);
  });

  test('поля неверного типа отбрасываются по одному', async () => {
    const fs = new MemFs();
    fs.files.set(STATE_PATH, JSON.stringify({ remoteFileId: 5, lastSyncedVersion: '7', lastSyncedAt: 1, dirty: 'yes' }));
    expect(await new LocalVaultStore(fs).readState()).toEqual(EMPTY_SYNC_STATE);
  });

  test('сбой записи состояния не трогает прежнее', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.writeState(STATE);
    fs.failWrite = true;
    await expect(store.writeState({ ...STATE, dirty: false })).rejects.toThrow('disk full');
    fs.failWrite = false;
    expect(await store.readState()).toEqual(STATE);
  });

  test('состояние и хранилище — разные файлы; delete убирает оба', async () => {
    const fs = new MemFs();
    const store = new LocalVaultStore(fs);
    await store.write('vault-json');
    await store.writeState(STATE);
    expect(fs.files.size).toBe(2);
    await store.delete();
    expect(fs.files.size).toBe(0);
  });
});
