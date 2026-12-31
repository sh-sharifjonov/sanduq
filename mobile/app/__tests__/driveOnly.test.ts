// Режим «только Drive» (настройка «Хранить копию на устройстве» выкл): настоящие SyncEngine + LocalVaultStore на MemFs,
// Drive — фейк в памяти. Без сети.
import { type KdfParams, type Vault } from '../../../packages/core/src/sanduq';
import { SyncEngine } from '../../../packages/sync/src/SyncEngine';
import type { RemoteFileInfo, RemoteVaultStorage } from '../../../packages/sync/src/syncTypes';
import { createVaultStore, type VaultStoreDeps } from '../src/store/vaultStore';
import { LocalVaultStore, VAULT_FILE_NAME, SYNC_STATE_FILE_NAME } from '../src/sync/LocalVaultStore';
import { SyncController } from '../src/sync/SyncController';
import { authErrorText } from '../src/ui/messages';
import { PENDING_TEXT, syncStatusText } from '../src/ui/syncText';
import { MemFs, testSodium } from './helpers';

jest.mock('../src/services/sodium', () => ({ getSodium: jest.fn() }));

const KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
const GOOD = 'correct horse battery staple';
const VAULT_URI = 'file:///docs/' + VAULT_FILE_NAME;
const STATE_URI = 'file:///docs/' + SYNC_STATE_FILE_NAME;

class FakeDrive implements RemoteVaultStorage {
  json: string | null = null;
  version = 0;
  offline = false;
  uploads = 0;
  private info(): RemoteFileInfo { return { fileId: 'f1', version: this.version, modifiedTime: this.version }; }
  private check() { if (this.offline) throw new TypeError('Network request failed'); }
  async getInfo() { this.check(); return this.json === null ? null : this.info(); }
  async download() { this.check(); return { json: this.json!, info: this.info() }; }
  /** Все записанные версии: ревизия `r<version>`. */
  history: Array<{ id: string; json: string }> = [];
  async upload(json: string) { this.check(); this.uploads++; this.put(json); return this.info(); }
  put(json: string) { this.json = json; this.version++; this.history.push({ id: 'r' + this.version, json }); }
  async listRevisions() { this.check(); return this.history.map((r, i) => ({ id: r.id, modifiedTime: i + 1 })); }
  async downloadRevision(_f: string, id: string) { this.check(); return this.history.find((r) => r.id === id)?.json ?? null; }
}

/** Устройство: своя «файловая система», движок и хранилище; Drive общий. */
async function device(drive: FakeDrive, keepCopy = false) {
  const fs = new MemFs();
  const files = new LocalVaultStore(fs);
  const sodium = await testSodium();
  const engine = new SyncEngine({ remote: drive, local: files, sodium: async () => sodium });
  const setting = { keepCopy };
  const ctl = new SyncController({
    engine, remote: drive,
    account: { isConfigured: () => true, isSignedIn: () => true, restore: async () => true, signIn: async () => ({ ok: true }), signOut: async () => undefined },
    appState: { addEventListener: () => ({ remove: () => undefined }) },
    keepCopy: () => setting.keepCopy,
  });
  const deps: VaultStoreDeps = {
    sodium: async () => sodium, files, kdf: KDF, yieldToUi: async () => undefined,
    saveLocal: (v: Vault) => ctl.saveLocal(v),
    adoptVersion: (v, version) => engine.adoptVersion(v, version),
    driveOnly: () => !setting.keepCopy,
    fetchRemoteJson: () => engine.downloadRemote(),
  };
  const store = createVaultStore(deps);
  return { fs, files, engine, ctl, store, setting, drive };
}

/** Устройство A создало хранилище и загрузило его в Drive. */
async function seededDrive() {
  const drive = new FakeDrive();
  const a = await device(drive);
  await a.store.getState().createVault(GOOD, GOOD, true);
  await a.ctl.saveLocal(a.store.getState().vault!);   // как делает onUnlocked → правка
  await a.engine.sync(a.store.getState().vault!);
  return { drive, a };
}

async function until(cond: () => boolean) {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(cond()).toBe(true);
}

describe('разблокировка без локальной копии', () => {
  test('скачивает файл из Drive, открывает паролем и ничего не сохраняет на устройстве', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    expect(await b.files.exists()).toBe(false);

    expect(await b.store.getState().unlock(GOOD)).toEqual({ ok: true });
    expect(b.store.getState().vault).not.toBeNull();
    expect(b.fs.files.has(VAULT_URI)).toBe(false);         // файла хранилища нет
    expect(JSON.parse(b.fs.files.get(STATE_URI)!)).toMatchObject({ remoteFileId: 'f1', dirty: false });   // только состояние
    expect(await b.files.hasVault()).toBe(true);           // и по нему приложение знает, что идти на Unlock
  });

  test('неверный пароль — ошибка, на диск тоже ничего', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    expect(await b.store.getState().unlock('wrong password 123')).toEqual({ ok: false, error: 'wrongPassword' });
    expect(b.fs.files.has(VAULT_URI)).toBe(false);
  });

  test('биометрический ключ открывает так же, из Drive', async () => {
    const { drive, a } = await seededDrive();
    const key = a.store.getState().exportVaultKey()!;
    const keyId = a.store.getState().vault!.keyId;
    const b = await device(drive);
    expect(await b.store.getState().unlockWithKey(key, keyId)).toEqual({ ok: true });
    expect(b.fs.files.has(VAULT_URI)).toBe(false);
  });

  test('нет связи — понятное сообщение, хранилище не открыто', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    drive.offline = true;
    expect(await b.store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'driveOffline' });
    expect(b.store.getState().vault).toBeNull();
    expect(authErrorText.driveOffline).toBe(
      'Нет связи с Google Drive — база хранится только в Drive. Включите «Хранить копию на устройстве», чтобы открывать без сети.');
  });

  test('в Drive файла нет — «хранилища нет», не открыто', async () => {
    const b = await device(new FakeDrive());
    expect(await b.store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'noRemote' });
    expect(b.store.getState().vault).toBeNull();
  });

  test('с включённой копией и без файла поведение прежнее — «не найдено», сеть не трогаем', async () => {
    const drive = new FakeDrive();
    const b = await device(drive, true);
    drive.offline = true;
    expect(await b.store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'noVault' });
  });
});

describe('правки без копии', () => {
  test('до загрузки зашифрованный файл остаётся, после успешной загрузки — удаляется', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    await b.store.getState().unlock(GOOD);
    const vault = b.store.getState().vault!;
    b.ctl.start(vault, () => undefined);
    await until(() => b.ctl.useStatus.getState().indicator === 'synced');

    drive.offline = true;
    expect((await b.store.getState().addEntry({ title: 'Mail', password: 'p@ss-secret' })).ok).toBe(true);
    expect(b.fs.files.has(VAULT_URI)).toBe(true);           // правка не потеряется
    expect(b.fs.files.get(VAULT_URI)).not.toContain('Mail');   // на диске только шифротекст
    expect(b.fs.files.get(VAULT_URI)).not.toContain('p@ss-secret');
    expect(b.ctl.useStatus.getState().pending).toBe(true);
    expect(syncStatusText('offline', null, 0, true)).toBe(PENDING_TEXT);

    await b.ctl.refresh();                                   // всё ещё нет сети
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    expect(b.ctl.useStatus.getState().pending).toBe(true);

    drive.offline = false;
    expect((await b.ctl.refresh())?.status).toBe('uploaded');
    await until(() => !b.fs.files.has(VAULT_URI));
    await until(() => !b.ctl.useStatus.getState().pending);
    b.ctl.stop();

    // правка действительно в Drive: третье устройство видит её
    const c = await device(drive);
    await c.store.getState().unlock(GOOD);
    expect(c.store.getState().vault!.entriesList.map((e) => e.title)).toEqual(['Mail']);
    expect(c.fs.files.has(VAULT_URI)).toBe(false);
  });

  test('неотправленные правки открываются с устройства после перезапуска (не теряются)', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    await b.store.getState().unlock(GOOD);
    drive.offline = true;
    await b.store.getState().addEntry({ title: 'Offline edit' });
    b.store.getState().lock();

    const again = createVaultStore({ ...(await deviceDeps(b)) });
    expect(await again.getState().unlock(GOOD)).toEqual({ ok: true });   // сети нет, но локальный файл с правкой есть
    expect(again.getState().vault!.entriesList.map((e) => e.title)).toEqual(['Offline edit']);
  });
});

async function deviceDeps(d: Awaited<ReturnType<typeof device>>): Promise<VaultStoreDeps> {
  const sodium = await testSodium();
  return { sodium: async () => sodium, files: d.files, kdf: KDF, yieldToUi: async () => undefined,
    driveOnly: () => !d.setting.keepCopy, fetchRemoteJson: () => d.engine.downloadRemote() };
}

describe('переключатель «Хранить копию на устройстве»', () => {
  test('включили — текущий зашифрованный файл пишется локально, после синка он остаётся', async () => {
    const { drive } = await seededDrive();
    const b = await device(drive);
    await b.store.getState().unlock(GOOD);
    const vault = b.store.getState().vault!;
    b.ctl.start(vault, () => undefined);
    await until(() => b.ctl.useStatus.getState().indicator === 'synced');
    expect(b.fs.files.has(VAULT_URI)).toBe(false);

    b.setting.keepCopy = true;
    await b.ctl.applyKeepCopy(vault);
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    await until(() => b.ctl.useStatus.getState().indicator === 'synced' && drive.uploads >= 2);
    await new Promise((r) => setTimeout(r, 20));
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    expect(b.ctl.useStatus.getState().pending).toBe(false);
    b.ctl.stop();
  });

  test('выключили при чистом состоянии — локальный файл удаляется', async () => {
    const drive = new FakeDrive();
    const b = await device(drive, true);
    await b.store.getState().createVault(GOOD, GOOD, true);
    const vault = b.store.getState().vault!;
    b.ctl.start(vault, () => undefined);
    await until(() => b.ctl.useStatus.getState().indicator === 'synced');
    expect(b.fs.files.has(VAULT_URI)).toBe(true);

    b.setting.keepCopy = false;
    await b.ctl.applyKeepCopy(vault);
    expect(b.fs.files.has(VAULT_URI)).toBe(false);
    b.ctl.stop();
  });

  test('выключили при неотправленных правках — файл остаётся, пока не загрузится', async () => {
    const drive = new FakeDrive();
    const b = await device(drive, true);
    await b.store.getState().createVault(GOOD, GOOD, true);
    const vault = b.store.getState().vault!;
    b.ctl.start(vault, () => undefined);
    await until(() => b.ctl.useStatus.getState().indicator === 'synced');

    drive.offline = true;
    await b.store.getState().addEntry({ title: 'Unsent' });
    b.setting.keepCopy = false;
    await b.ctl.applyKeepCopy(vault);
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    expect(b.ctl.useStatus.getState().pending).toBe(true);

    drive.offline = false;
    await b.ctl.refresh();
    await until(() => !b.fs.files.has(VAULT_URI));
    b.ctl.stop();
  });
});

describe('файл в Drive повреждён, копии на устройстве нет', () => {
  test('прежняя версия паролем → неотправленная копия; Drive меняется только после «Исправить»', async () => {
    const { drive } = await seededDrive();
    drive.put('{"format":"sanduq","version":2}');
    const broken = drive.json;
    const b = await device(drive);
    expect(await b.store.getState().unlock(GOOD)).toEqual({ ok: false, error: 'corrupted' });
    expect(await b.store.getState().onlyInDrive()).toBe(true);

    const list = await b.ctl.listVersions();
    const old = list.status === 'ok' ? list.versions![1]! : null;
    expect(await b.ctl.openVersion(old!)).toEqual({ status: 'needsPassword' });
    const r = await b.ctl.openVersion(old!, GOOD);
    if (r.status !== 'opened') throw new Error(r.status);
    expect(await b.store.getState().adoptVersion(old!, r.vault)).toEqual({ ok: true });
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    expect(await b.store.getState().onlyInDrive()).toBe(false);

    b.ctl.start(r.vault, () => undefined);
    await until(() => b.ctl.useStatus.getState().indicator === 'remoteCorrupted');
    expect(drive.json).toBe(broken);
    expect(b.fs.files.has(VAULT_URI)).toBe(true);
    expect((await b.ctl.repairRemote())?.status).toBe('merged');
    await until(() => !b.fs.files.has(VAULT_URI));
    expect(b.ctl.useStatus.getState().indicator).toBe('synced');
    expect(drive.json).not.toBe(broken);
    b.ctl.stop();
  });
});
