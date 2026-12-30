import _sodium from 'libsodium-wrappers-sumo';
import { Vault, generateRecoveryCode, type Sodium } from 'sanduq-core/src/sanduq';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { runVaultJob } from '../src/vault/vaultJob';

let sodium: Sodium;
beforeAll(async () => {
  await _sodium.ready;
  sodium = _sodium as unknown as Sodium;
});

const PASSWORD = 'correct horse battery';

// Real Argon2id at the default 64 MiB, several times per test: 5 s (vitest default) is too tight on a loaded machine.
const KDF_TIMEOUT = { timeout: 60_000 };

describe('runVaultJob', KDF_TIMEOUT, () => {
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

describe('runVaultJob: rotation and recovery (ADR 0008)', KDF_TIMEOUT, () => {
  const NEW = 'brand new password!';
  const make = (code: string | null) => {
    const c = runVaultJob(sodium, { op: 'create', password: PASSWORD, recoveryCode: code });
    if (!c.ok) throw new Error('create failed');
    return c;
  };
  const open = (json: string, password: string) => runVaultJob(sodium, { op: 'open', json, password });

  it('create with a recovery code makes a vault the code opens', () => {
    const code = generateRecoveryCode(sodium);
    const c = make(code);
    expect(Vault.openWithRecoveryCode(sodium, c.json, code).hasRecoveryCode).toBe(true);
  });

  it('rotate: new password opens, the old one does not, the key and kid change', () => {
    const c = make(null);
    const kid = JSON.parse(c.json).kid as string;
    const r = runVaultJob(sodium, { op: 'rotate', json: c.json, password: PASSWORD, newPassword: NEW, recoveryCode: null });
    if (!r.ok) throw new Error('rotate failed');
    expect(r.key).not.toEqual(c.key);
    expect(JSON.parse(r.json).kid).not.toBe(kid);
    expect(open(r.json, NEW).ok).toBe(true);
    expect(open(r.json, PASSWORD)).toEqual({ ok: false, error: 'wrong-password' });
    // the old key still reads the old file only through the keyring of the new one (core's job); here: the new file is v2 with a keyring
    expect(JSON.parse(r.json).keyring).toHaveLength(1);
  });

  it('rotate with the wrong current password changes nothing', () => {
    const c = make(null);
    expect(runVaultJob(sodium, { op: 'rotate', json: c.json, password: 'not the password', newPassword: NEW, recoveryCode: null })).toEqual({ ok: false, error: 'wrong-password' });
  });

  it('rotate keeps the retyped code only when it is right (confirmCode), else wrong-code', () => {
    const code = generateRecoveryCode(sodium);
    const c = make(code);
    const bad = runVaultJob(sodium, { op: 'rotate', json: c.json, password: PASSWORD, newPassword: NEW, recoveryCode: generateRecoveryCode(sodium), confirmCode: generateRecoveryCode(sodium) });
    expect(bad).toEqual({ ok: false, error: 'wrong-code' });
    const garbage = runVaultJob(sodium, { op: 'rotate', json: c.json, password: PASSWORD, newPassword: NEW, recoveryCode: code, confirmCode: 'nope' });
    expect(garbage).toEqual({ ok: false, error: 'wrong-code' });
    const ok = runVaultJob(sodium, { op: 'rotate', json: c.json, password: PASSWORD, newPassword: NEW, recoveryCode: code, confirmCode: code });
    if (!ok.ok) throw new Error('rotate failed');
    expect(Vault.openWithRecoveryCode(sodium, ok.json, code).hasRecoveryCode).toBe(true);
  });

  it('rotate with a null code removes the slot', () => {
    const c = make(generateRecoveryCode(sodium));
    const r = runVaultJob(sodium, { op: 'rotate', json: c.json, password: PASSWORD, newPassword: PASSWORD, recoveryCode: null });
    if (!r.ok) throw new Error('rotate failed');
    expect(JSON.parse(r.json).slots).toHaveLength(1);
  });

  it('recover: the code opens, the new password and the NEW code apply, the old code is dead', () => {
    const oldCode = generateRecoveryCode(sodium);
    const newCode = generateRecoveryCode(sodium);
    const c = make(oldCode);
    const r = runVaultJob(sodium, { op: 'recover', json: c.json, code: oldCode.toLowerCase().replace(/-/g, ' '), newPassword: NEW, newCode });
    if (!r.ok) throw new Error('recover failed');
    expect(open(r.json, NEW).ok).toBe(true);
    expect(open(r.json, PASSWORD).ok).toBe(false);
    expect(Vault.openWithRecoveryCode(sodium, r.json, newCode).hasRecoveryCode).toBe(true);
    expect(() => Vault.openWithRecoveryCode(sodium, r.json, oldCode)).toThrow();
  });

  it('recover: wrong or malformed code is wrong-code; a vault without a code is no-code', () => {
    const c = make(generateRecoveryCode(sodium));
    const job = (json: string, code: string) => runVaultJob(sodium, { op: 'recover', json, code, newPassword: NEW, newCode: generateRecoveryCode(sodium) });
    expect(job(c.json, generateRecoveryCode(sodium))).toEqual({ ok: false, error: 'wrong-code' });
    expect(job(c.json, 'short')).toEqual({ ok: false, error: 'wrong-code' });
    expect(job(make(null).json, generateRecoveryCode(sodium))).toEqual({ ok: false, error: 'no-code' });
    expect(job('nope', generateRecoveryCode(sodium))).toEqual({ ok: false, error: 'format' });
  });
});
