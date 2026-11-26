// Проверка совместимости с C#: открываем файл от C#, создаём файл для C#, сверяем merge.
//   npm test   (перед этим: dotnet run --project desktop/tools/Sanduq.VectorGen -- generate test-vectors)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, mergeEntries, WrongPasswordError, VaultFormatError, type Sodium, type VaultEntry } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;

  // 1. C# → JS
  const expected = JSON.parse(readFileSync(join(dir, 'vault-from-csharp.expected.json'), 'utf8'));
  const fileFromCs = readFileSync(join(dir, 'vault-from-csharp.json'), 'utf8');
  const nfdPassword = (expected.password as string).normalize('NFD');
  assert.notEqual(nfdPassword, expected.password, 'test needs a password that differs in NFD');

  const v = Vault.open(s, fileFromCs, nfdPassword);
  assert.deepEqual(v.allEntries, expected.entries);
  assert.deepEqual(v.allFolders, expected.folders);
  assert.ok(v.allFolders.length > 0 && v.allFolders.some(f => f.deleted), 'C# vector must contain folders and a deleted folder');
  assert.throws(() => Vault.open(s, fileFromCs, 'wrong'), WrongPasswordError);
  // Удалённая папка «Старое» отдала запись в «Работа» (§4.1).
  const work = v.foldersList.find(f => f.name === 'Работа')!;
  assert.deepEqual(v.entriesIn(work.id, false).map(e => e.title), ['Старый сервер']);
  assert.deepEqual(v.pathOf(v.entriesList.find(e => e.title === 'GitHub')!.folderId).map(f => f.name), ['Работа', 'Разработка']);
  console.log(`C# → JS: OK (${v.allFolders.length} folders, ${v.allEntries.length} entries, NFD password accepted)`);

  // 2. Подмена заголовка
  const tampered = JSON.parse(fileFromCs); tampered.kdf.mem = 100 * 1024 * 1024 * 1024;
  assert.throws(() => Vault.open(s, JSON.stringify(tampered), expected.password), VaultFormatError);
  console.log('Tamper/DoS checks: OK');

  // 3. JS → C#
  const password = 'js-пароль-😀';
  const js = Vault.create(s, password);
  const home = js.addFolder('Дом');
  const net = js.addFolder('Сеть', home.id);
  const trash = js.addFolder('Корзина', home.id);
  js.add({ title: 'Wi-Fi дома', password: 'qwerty"\\\n', folderId: net.id, tags: ['Home', ' net', 'home'] });
  js.add({ title: 'Роутер', folderId: trash.id });
  js.deleteFolder(trash.id);
  const tmp = js.add({ title: 'temp' });
  js.delete(tmp.id);
  writeFileSync(join(dir, 'vault-from-js.json'), js.save());
  writeFileSync(join(dir, 'vault-from-js.expected.json'), JSON.stringify({ password, folders: js.allFolders, entries: js.allEntries }, null, 2));
  console.log('JS → C#: vault-from-js.json written');

  // 4. Merge — те же правила, что в C# (VaultDataAndMergeTests.Merge_IsCommutative)
  const E = (id: string, updatedAt: number, title: string, deleted = false): VaultEntry =>
    ({ id, title, username: '', password: '', url: '', folderId: '', notes: '', tags: [], createdAt: 1, updatedAt, deleted });
  const left = [E('a', 5, 'x'), E('b', 1, 'b1'), E('c', 7, 'c')];
  const right = [E('a', 5, 'y'), E('b', 2, 'b2'), E('d', 1, 'd')];
  const lr = mergeEntries(left, right), rl = mergeEntries(right, left);
  assert.deepEqual(lr, rl);
  assert.deepEqual(lr.map(e => e.title), ['y', 'b2', 'c', 'd']);
  assert.equal(mergeEntries([E('a', 5, 'edit')], [E('a', 5, '', true)])[0].deleted, true);
  console.log('Merge rules: OK');
}

main().catch(e => { console.error(e); process.exit(1); });
