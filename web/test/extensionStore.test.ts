// The extension's writes with the real core and SyncEngine; chrome.storage and Drive are in memory.
import _sodium from 'libsodium-wrappers-sumo';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Vault, type Sodium } from 'sanduq-core/src/sanduq';

const area = () => {
  let data: Record<string, unknown> = {};
  return {
    get: async () => structuredClone(data),
    set: async (d: object) => { data = { ...data, ...structuredClone(d) }; },
    remove: async (keys: string[]) => { for (const k of keys) delete data[k]; },
    clear: async () => { data = {}; },
  };
};
let tail: Promise<unknown> = Promise.resolve();
const locks = { request: (_: string, fn: () => Promise<unknown>) => { const r = tail.then(fn); tail = r.catch(() => undefined); return r; } };

const KDF = { ops: 1, mem: 8 * 1024 * 1024 };
const drive = { json: '', version: 1, uploads: 0, online: true };
vi.stubGlobal('navigator', { locks });
vi.stubGlobal('chrome', { storage: { local: area(), session: area() } });
vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
  if (!drive.online) throw new TypeError('offline');
  const info = () => ({ id: 'F', version: String(drive.version), modifiedTime: '2026-12-01T00:00:00Z', createdTime: '2026-12-01T00:00:00Z' });
  if (init.method === 'PATCH') {
    drive.json = /octet-stream\r\n\r\n([\s\S]*)\r\n--/.exec(init.body as string)![1]!;
    drive.version++;
    drive.uploads++;
    return Response.json(info());
  }
  return url.includes('alt=media') ? new Response(drive.json) : Response.json({ files: [info()] });
});

const store = await import('../extension/store');
let s: Sodium;
const titles = (json: string, password = 'one') => Vault.open(s, json, password).entriesList.map((e) => e.title).sort();
const login = (title: string) => ({ title, username: 'me', password: 'pw', url: 'https://x.test' });
/** Another device edits the Drive file. */
const elsewhere = (change: (v: Vault) => void) => {
  const v = Vault.open(s, drive.json, 'one');
  change(v);
  drive.json = v.save();
  drive.version++;
};
const open = async () => {
  const v = Vault.open(s, (await store.local.get()).json!, 'one');
  await store.session.set({ key: [...v.exportVaultKey()] });
};

beforeEach(async () => {
  await _sodium.ready;
  s = _sodium as unknown as Sodium;
  await store.signOut();
  const v = Vault.create(s, 'one', KDF);
  v.add({ title: 'Old', username: 'me', password: 'old', url: 'https://x.test', notes: 'keep' });
  Object.assign(drive, { json: v.save(), version: 1, uploads: 0, online: true });
  await store.session.set({ token: { value: 't', expiresAt: Date.now() + 1e6 } });
  await store.syncVault();
  await open();
});

describe('extension store', () => {
  it('reading never writes to Drive', async () => {
    elsewhere((v) => v.add(login('Phone')));
    await store.syncVault();
    expect(titles((await store.local.get()).json!)).toEqual(['Old', 'Phone']);
    expect(drive.uploads).toBe(0);
  });

  it('a saved login is merged with what another device changed meanwhile', async () => {
    elsewhere((v) => v.add(login('Phone')));
    expect(await store.saveLogin(login('New'))).toBe(true);
    await store.syncVault();
    expect(titles(drive.json)).toEqual(['New', 'Old', 'Phone']);
    expect((await store.local.get()).sync?.dirty).toBe(false);
  });

  it('an update changes the password only', async () => {
    const id = (await store.openVault())!.entriesList[0]!.id;
    await store.saveLogin({ ...login('Ignored'), password: 'fresh' }, id);
    await store.syncVault();
    expect(Vault.open(s, drive.json, 'one').entriesList).toMatchObject([{ title: 'Old', password: 'fresh', notes: 'keep' }]);
  });

  it('a trashed entry (ADR 0013) is not offered and not updated; a login saved for its site is a new entry', async () => {
    const id = (await store.openVault())!.entriesList[0]!.id;
    elsewhere((v) => v.trash(id));
    await store.syncVault();
    expect((await store.openVault())!.entriesList).toEqual([]); // what the popup, the hotkey and the save question match against
    expect(await store.saveLogin(login('Old'), id)).toBe(false);
    expect(await store.saveLogin(login('Again'))).toBe(true);
    await store.syncVault();
    const v = Vault.open(s, drive.json, 'one');
    expect(v.entriesList).toMatchObject([{ title: 'Again' }]);
    expect(v.trashList).toMatchObject([{ id, password: 'old' }]);
  });

  it('offline, then locked: the unsent login is not overwritten and goes out after the unlock', async () => {
    drive.online = false;
    await store.saveLogin(login('New'));
    await expect(store.syncVault()).rejects.toMatchObject({ reason: 'offline' });
    drive.online = true;
    elsewhere((v) => v.add(login('Phone')));
    await store.lock();
    await store.syncVault();
    expect(titles((await store.local.get()).json!)).toEqual(['New', 'Old']);
    expect(drive.uploads).toBe(0);
    await open();
    await store.syncVault();
    expect(titles(drive.json)).toEqual(['New', 'Old', 'Phone']);
  });

  it('master password changed elsewhere: asks for it, then both sides are kept', async () => {
    await store.saveLogin(login('New'));
    elsewhere((v) => { v.add(login('Phone')); v.rotate('two', null, KDF); });
    await expect(store.syncVault()).rejects.toMatchObject({ reason: 'needs-password' });
    expect(await store.mergeWithPassword('nope')).toBe('wrong');
    expect(await store.mergeWithPassword('two')).toBe('ok');
    expect(titles(drive.json, 'two')).toEqual(['New', 'Old', 'Phone']);
    expect((await store.openVault())?.entriesList).toHaveLength(3);
  });

  it('another vault in this Drive is never overwritten by unsent entries', async () => {
    await store.saveLogin(login('New'));
    drive.json = Vault.create(s, 'other', KDF).save();
    drive.version++;
    await expect(store.syncVault()).rejects.toMatchObject({ reason: 'different-vault' });
    expect(drive.uploads).toBe(0);
    expect(titles((await store.local.get()).json!)).toEqual(['New', 'Old']);
  });

  it('locked: nothing is saved', async () => {
    await store.lock();
    expect(await store.saveLogin(login('New'))).toBe(false);
  });
});
