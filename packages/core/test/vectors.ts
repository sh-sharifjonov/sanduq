// Эталонные файлы из test-vectors/ открываются как есть (без генерации C#): содержимое == *.expected.json.
// Запускается первым в `npm test`, до crosscheck (тот перезаписывает js-векторы).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, WrongPasswordError, type Sodium } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;

  const names = readdirSync(dir).filter(n => n.endsWith('.expected.json')).map(n => n.slice(0, -'.expected.json'.length));
  assert.ok(names.length >= 6, 'expected the committed vault vectors');
  for (const name of names) {
    const exp = JSON.parse(readFileSync(join(dir, `${name}.expected.json`), 'utf8'));
    const file = readFileSync(join(dir, `${name}.json`), 'utf8');
    const v = Vault.open(s, file, exp.password);
    assert.deepEqual(v.allEntries, exp.entries, name);
    assert.deepEqual(v.allFolders, exp.folders, name);
    if (exp.oldPassword) assert.throws(() => Vault.open(s, file, exp.oldPassword), WrongPasswordError, name);
    console.log(`vector ${name}: OK`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
