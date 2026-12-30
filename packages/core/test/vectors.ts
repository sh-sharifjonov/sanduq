// Эталонные файлы из test-vectors/ открываются как есть: содержимое == *.expected.json.
// v1 (vault-from-csharp*, vault-from-js*) заморожены; v2 (vault-v2*) записаны genV2Vectors.ts.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, WrongPasswordError, type Sodium, type VaultEntry } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');

/** Ожидание в виде нынешней записи: у v1 тегов нет, totp пустой; в файлах до ADR 0010 нет полей иконки, до ADR 0012 — резервных кодов. */
const asV2 = (entries: (Partial<VaultEntry> & { tags?: unknown })[]) =>
  entries.map(({ tags, ...e }) => ({ backupCodes: [], icon: '', iconFetchedAt: 0, ...e, ...(tags === undefined ? {} : { totp: '' }) }));

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;

  const names = readdirSync(dir).filter(n => n.endsWith('.expected.json')).map(n => n.slice(0, -'.expected.json'.length));
  assert.ok(names.length >= 6, 'expected the committed vault vectors');
  for (const name of names) {
    const exp = JSON.parse(readFileSync(join(dir, `${name}.expected.json`), 'utf8'));
    const file = readFileSync(join(dir, `${name}.json`), 'utf8');
    const v = Vault.open(s, file, exp.password);
    assert.deepEqual(v.allEntries, asV2(exp.entries), name);
    assert.deepEqual(v.allFolders, exp.folders, name);
    assert.equal(JSON.parse(v.save()).version, name.startsWith('vault-v3') ? 3 : 2, `${name}: v3 only with backup codes`);
    if (exp.oldPassword) assert.throws(() => Vault.open(s, file, exp.oldPassword), WrongPasswordError, name);
    if (exp.recoveryCode) {
      const r = Vault.openWithRecoveryCode(s, file, exp.recoveryCode);
      assert.deepEqual(r.allEntries, asV2(exp.entries), `${name}: recovery code`);
    }
    console.log(`vector ${name}: OK`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
