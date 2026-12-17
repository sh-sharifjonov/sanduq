import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atomicWrite, checkText, isSanduqPath, MAX_STATE_BYTES, stateKey, VaultFileStore } from '../src/vaultFile.js';

let dir: string;
let store: VaultFileStore;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sanduq-vf-'));
  store = new VaultFileStore(join(dir, 'userData'), join(dir, 'Documents'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('path config', () => {
  it('defaults to Documents/Sanduq/vault.sanduq', async () => {
    expect(await store.path()).toBe(join(dir, 'Documents', 'Sanduq', 'vault.sanduq'));
    expect(await store.read()).toBeNull();
  });
  it('remembers a chosen path across instances', async () => {
    const p = join(dir, 'my.sanduq');
    await store.setPath(p);
    expect(await new VaultFileStore(join(dir, 'userData'), join(dir, 'Documents')).path()).toBe(p);
  });
  it('ignores a corrupt or foreign config', async () => {
    await mkdir(join(dir, 'userData'), { recursive: true });
    await writeFile(join(dir, 'userData', 'vault-file.json'), '{"path":"relative.txt"}');
    expect(await store.path()).toBe(join(dir, 'Documents', 'Sanduq', 'vault.sanduq'));
  });
  it('rejects paths that are not absolute .sanduq files', async () => {
    expect(isSanduqPath('rel.sanduq')).toBe(false);
    expect(isSanduqPath(resolve('/x/a.txt'))).toBe(false);
    expect(isSanduqPath(resolve('/x/a.SANDUQ'))).toBe(true);
    await expect(store.setPath('rel.sanduq')).rejects.toThrow();
  });
});

describe('state key', () => {
  it('is a sha256 of the absolute path, stable and distinct per file', () => {
    expect(stateKey(resolve('/a/v.sanduq'))).toMatch(/^[0-9a-f]{64}$/);
    expect(stateKey(resolve('/a/v.sanduq'))).toBe(stateKey(resolve('/a/../a/v.sanduq')));
    expect(stateKey(resolve('/a/v.sanduq'))).not.toBe(stateKey(resolve('/b/v.sanduq')));
  });
  it('keeps state per file, outside the vault file', async () => {
    await store.write('VAULT');
    await store.writeState('{"dirty":true}');
    expect(await store.readState()).toBe('{"dirty":true}');
    expect(await readFile(await store.path(), 'utf8')).toBe('VAULT');
    await store.setPath(join(dir, 'other.sanduq'));
    expect(await store.readState()).toBeNull(); // another file starts with a fresh sync state
  });
});

describe('atomic write', () => {
  it('writes through a temp file and leaves no temp behind', async () => {
    const f = join(dir, 'a.sanduq');
    await atomicWrite(f, 'one');
    await atomicWrite(f, 'two');
    expect(await readFile(f, 'utf8')).toBe('two');
    expect((await readdir(dir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
  it('failure leaves the old file intact', async () => {
    const f = join(dir, 'a.sanduq');
    await atomicWrite(f, 'old');
    // A directory squats on the temp name, so the temp file cannot be opened.
    await mkdir(`${f}.${process.pid}.tmp`);
    await expect(atomicWrite(f, 'new')).rejects.toThrow();
    expect(await readFile(f, 'utf8')).toBe('old');
  });
  it('store.write creates the default directory', async () => {
    await store.write('{"v":1}');
    expect(await store.read()).toBe('{"v":1}');
  });
});

describe('input validation', () => {
  it('accepts only strings under the cap', async () => {
    expect(checkText('x', 10)).toBe('x');
    for (const bad of [1, null, undefined, {}, 'x'.repeat(11)]) expect(() => checkText(bad, 10)).toThrow();
    await expect(store.write(42)).rejects.toThrow();
    await expect(store.writeState('x'.repeat(MAX_STATE_BYTES + 1))).rejects.toThrow();
    expect(await store.read()).toBeNull();
  });
});

describe('switchTo (Open file)', () => {
  it('refuses late writes of the old vault until the new file is read', async () => {
    const other = join(dir, 'other.sanduq');
    await writeFile(other, 'OTHER', 'utf8');
    await store.switchTo(other);
    await expect(store.write('OLD')).rejects.toThrow();
    await expect(store.writeState('{"dirty":true}')).rejects.toThrow();
    expect(await readFile(other, 'utf8')).toBe('OTHER');
    expect(await store.read()).toBe('OTHER');
    await store.write('NEW');
    expect(await readFile(other, 'utf8')).toBe('NEW');
  });
});

describe('saveAs', () => {
  it('copies content and sync state, then switches', async () => {
    await store.write('VAULT');
    await store.writeState('{"dirty":false}');
    const target = join(dir, 'new', 'copy.sanduq');
    await store.saveAs(target);
    expect(await store.path()).toBe(target);
    expect(await store.read()).toBe('VAULT');
    expect(await store.readState()).toBe('{"dirty":false}');
  });
  it('fails without a current file and keeps the path', async () => {
    const before = await store.path();
    await expect(store.saveAs(join(dir, 'x.sanduq'))).rejects.toThrow();
    expect(await store.path()).toBe(before);
    await expect(store.saveAs(join(dir, 'x.txt'))).rejects.toThrow();
  });
});

describe('exists (a new vault never replaces a file)', () => {
  it('is true only when a file is at the path', async () => {
    const p = join(dir, 'x.sanduq');
    expect(await store.exists(p)).toBe(false);
    await writeFile(p, '{}');
    expect(await store.exists(p)).toBe(true);
  });
});
