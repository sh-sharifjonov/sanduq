// Совместимость с C#: замороженные файлы от удалённого C#-ядра открываются ядром v2; сверяем merge.
//   npm test. vault-from-csharp* заморожены: C#-ядро удалено на L1, его файлы должны открываться всегда.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, mergeEntries, WrongPasswordError, VaultFormatError, type Sodium, type VaultEntry } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');

/** Ожидание v1 (с tags) в виде записи schema 2: тегов нет, totp пустой (ADR 0008, решение 9). */
const asV2 = (entries: (VaultEntry & { tags?: unknown })[]) =>
  entries.map(({ tags: _drop, ...e }) => ({ ...e, totp: '', backupCodes: [], icon: '', iconFetchedAt: 0 }));

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;

  // 1. C# → JS
  const expected = JSON.parse(readFileSync(join(dir, 'vault-from-csharp.expected.json'), 'utf8'));
  const fileFromCs = readFileSync(join(dir, 'vault-from-csharp.json'), 'utf8');
  const nfdPassword = (expected.password as string).normalize('NFD');
  assert.notEqual(nfdPassword, expected.password, 'test needs a password that differs in NFD');

  const v = Vault.open(s, fileFromCs, nfdPassword);
  assert.deepEqual(v.allEntries, asV2(expected.entries));
  assert.deepEqual(v.allFolders, expected.folders);
  assert.ok(v.allFolders.length > 0 && v.allFolders.some(f => f.deleted), 'C# vector must contain folders and a deleted folder');
  assert.throws(() => Vault.open(s, fileFromCs, 'wrong'), WrongPasswordError);
  // Удалённая папка «Старое» отдала запись в «Работа» (§4.1).
  const work = v.foldersList.find(f => f.name === 'Работа')!;
  assert.deepEqual(v.entriesIn(work.id, false).map(e => e.title), ['Старый сервер']);
  assert.deepEqual(v.pathOf(v.entriesList.find(e => e.title === 'GitHub')!.folderId).map(f => f.name), ['Работа', 'Разработка']);
  console.log(`C# → JS: OK (${v.allFolders.length} folders, ${v.allEntries.length} entries, NFD password accepted)`);

  // 1b. C# → JS: пароль сменён через ChangePassword (вместе с KDF) — открывается только новым.
  {
    const exp = JSON.parse(readFileSync(join(dir, 'vault-from-csharp-changed-password.expected.json'), 'utf8'));
    const file = readFileSync(join(dir, 'vault-from-csharp-changed-password.json'), 'utf8');
    const nfd = (exp.password as string).normalize('NFD');
    assert.notEqual(nfd, exp.password, 'test needs a new password that differs in NFD');
    const cv = Vault.open(s, file, nfd);
    assert.deepEqual(cv.allEntries, asV2(exp.entries));
    assert.deepEqual(cv.allFolders, exp.folders);
    assert.ok(cv.allEntries.length > 0, 'changed-password vector must contain entries');
    assert.deepEqual(JSON.parse(file).kdf.ops, 2, 'changed-password vector must carry the new KDF params');
    assert.throws(() => Vault.open(s, file, exp.oldPassword), WrongPasswordError);
    console.log(`C# → JS (changed password): OK (${cv.allEntries.length} entries, old password rejected)`);
  }

  // 1c. C# → JS: пустое хранилище.
  {
    const exp = JSON.parse(readFileSync(join(dir, 'vault-from-csharp-empty.expected.json'), 'utf8'));
    const ev = Vault.open(s, readFileSync(join(dir, 'vault-from-csharp-empty.json'), 'utf8'), exp.password);
    assert.deepEqual([exp.entries, exp.folders], [[], []]);
    assert.deepEqual([ev.allEntries, ev.allFolders, ev.folderTree], [[], [], []]);
    console.log('C# → JS (empty): OK');
  }

  // 2. Подмена заголовка
  const tampered = JSON.parse(fileFromCs); tampered.kdf.mem = 100 * 1024 * 1024 * 1024;
  assert.throws(() => Vault.open(s, JSON.stringify(tampered), expected.password), VaultFormatError);
  console.log('Tamper/DoS checks: OK');

  // 3. Файлы v1 от прежнего JS-ядра (vault-from-js*) заморожены и проверяются в vectors.ts.

  // 4. Merge — те же правила, что в C# (VaultDataAndMergeTests.Merge_IsCommutative)
  const E = (id: string, updatedAt: number, title: string, deleted = false): VaultEntry =>
    ({ id, title, username: '', password: '', url: '', folderId: '', notes: '', totp: '', backupCodes: [], icon: '', iconFetchedAt: 0, createdAt: 1, updatedAt, deleted });
  const left = [E('a', 5, 'x'), E('b', 1, 'b1'), E('c', 7, 'c')];
  const right = [E('a', 5, 'y'), E('b', 2, 'b2'), E('d', 1, 'd')];
  const lr = mergeEntries(left, right), rl = mergeEntries(right, left);
  assert.deepEqual(lr, rl);
  assert.deepEqual(lr.map(e => e.title), ['y', 'b2', 'c', 'd']);
  assert.equal(mergeEntries([E('a', 5, 'edit')], [E('a', 5, '', true)])[0].deleted, true);
  console.log('Merge rules: OK');
}

main().catch(e => { console.error(e); process.exit(1); });
