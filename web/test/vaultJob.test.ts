import _sodium from 'libsodium-wrappers-sumo';
import { Vault, type Sodium } from 'sanduq-core/src/sanduq';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { runVaultJob } from '../src/vault/vaultJob';

let sodium: Sodium;
beforeAll(async () => {
  await _sodium.ready;
  sodium = _sodium as unknown as Sodium;
});

const PASSWORD = 'correct horse battery';

describe('runVaultJob', () => {
  it('create -> open round trip returns the file and a key that opens it', () => {
    const created = runVaultJob(sodium, { op: 'create', password: PASSWORD });
    if (!created.ok) throw new Error('create failed');
    const opened = runVaultJob(sodium, { op: 'open', password: PASSWORD, json: created.json });
    if (!opened.ok) throw new Error('open failed');
    expect(opened.key).toEqual(created.key);
    const vault = Vault.openWithKey(sodium, created.json, created.key);
    expect(vault.entriesList).toHaveLength(0);
    vault.lock();
  });

  it('wrong password is a typed error without key or file', () => {
    const created = runVaultJob(sodium, { op: 'create', password: PASSWORD });
    if (!created.ok) throw new Error('create failed');
    expect(runVaultJob(sodium, { op: 'open', password: 'wrong password!', json: created.json })).toEqual({
      ok: false,
      error: 'wrong-password',
    });
  });

  it('garbage file is a format error', () => {
    expect(runVaultJob(sodium, { op: 'open', password: PASSWORD, json: 'nope' })).toEqual({ ok: false, error: 'format' });
  });

  it("zeroes the worker's own vault key; only the returned copy survives", () => {
    const wiped: Uint8Array[] = [];
    const spy = new Proxy(sodium, {
      get(target, prop, receiver) {
        if (prop === 'memzero')
          return (b: Uint8Array) => {
            wiped.push(b);
            target.memzero(b);
          };
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    const res = runVaultJob(spy, { op: 'create', password: PASSWORD });
    if (!res.ok) throw new Error('create failed');
    expect(res.key.some((b) => b !== 0)).toBe(true);
    const lockedKeys = wiped.filter((b) => b.length === 32 && b !== res.key);
    expect(lockedKeys.length).toBeGreaterThan(0);
    expect(lockedKeys.every((b) => b.every((x) => x === 0))).toBe(true);
    vi.restoreAllMocks();
  });
});
