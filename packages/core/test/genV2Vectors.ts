// Пишет эталонные v2-файлы в test-vectors/ (один раз; не входит в npm test — vectors.ts их только читает).
//   npx tsx test/genV2Vectors.ts
// Перезапуск меняет файлы (случайные nonce/salt/ключи): делать только при изменении формата, вместе с VAULT_FORMAT.md.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, generateRecoveryCode, type Sodium } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');
const KDF = { ops: 2, mem: 32 * 1024 * 1024 };

function write(name: string, v: Vault, expected: Record<string, unknown>) {
  writeFileSync(join(dir, `${name}.json`), v.save() + '\n');
  writeFileSync(join(dir, `${name}.expected.json`),
    JSON.stringify({ ...expected, folders: v.allFolders, entries: v.allEntries }, null, 2) + '\n');
  console.log(`${name}: written`);
}

async function main() {
  await _sodium.ready;
  const s = _sodium as unknown as Sodium;
  let t = 1_765_000_000_000;
  const now = () => t++;

  // 1. v2 с кодом восстановления: папки, удалённая папка и запись, TOTP, пароль, отличающийся в NFD.
  const password = 'v2-пароль-é-🔑';
  const recoveryCode = generateRecoveryCode(s);
  const v = Vault.create(s, password, KDF, now, recoveryCode);
  const work = v.addFolder('Работа');
  const dev = v.addFolder('Разработка', work.id);
  const old = v.addFolder('Старое');
  v.add({ title: 'GitHub', username: 'octo', password: 'gh-"\\\n', url: 'https://github.com', folderId: dev.id,
    totp: 'otpauth://totp/GitHub:octo?secret=JBSWY3DPEHPK3PXP&issuer=GitHub' });
  v.add({ title: 'Старый сервер', folderId: old.id, notes: 'строка 1\nстрока 2' });
  v.deleteFolder(old.id);
  v.delete(v.add({ title: 'temp' }).id);
  write('vault-v2', v, { password, recoveryCode });

  // 2. v2 после двух ротаций: keyring из двух ключей, без кода, новые параметры KDF.
  const oldPassword = 'v2-старый';
  const r = Vault.create(s, oldPassword, KDF, now);
  r.add({ title: 'Mail', username: 'me@example.com', password: 'm@il' });
  r.rotate('v2-средний', null);
  r.rotate('v2-новый-Ёж', null, { ops: 3, mem: 16 * 1024 * 1024 });
  write('vault-v2-rotated', r, { password: 'v2-новый-Ёж', oldPassword });
}

main().catch(e => { console.error(e); process.exit(1); });
