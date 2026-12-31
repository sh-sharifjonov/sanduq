// Пишет эталонные v2-файлы в test-vectors/ (один раз; не входит в npm test — vectors.ts их только читает).
//   npx tsx test/genV2Vectors.ts
// Готовые файлы не трогает (они заморожены): дописывает только новые векторы — при изменении формата, вместе с VAULT_FORMAT.md.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import _sodium from 'libsodium-wrappers-sumo';
import { TRASH_DAYS, Vault, generateRecoveryCode, type Sodium } from '../src/sanduq';

const dir = join(__dirname, '..', '..', '..', 'test-vectors');
const KDF = { ops: 2, mem: 32 * 1024 * 1024 };

function write(name: string, v: Vault, expected: Record<string, unknown>) {
  if (existsSync(join(dir, `${name}.json`))) return;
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

  // 3. Иконки сайтов (ADR 0010): есть, у сайта нет, не загружалась.
  const i = Vault.create(s, 'v2-иконки', KDF, now);
  for (const [title, url] of [['Есть', 'https://sanduq.pages.dev/login'], ['Нет', 'https://example.org'], ['Не загружалась', 'https://example.net']])
    i.add({ title, url });
  i.setIcon('sanduq.pages.dev', readFileSync(join(__dirname, '..', '..', '..', 'assets', 'brand', 'export', 'linux', 'sanduq-16.png')));
  i.setIcon('example.org', null);
  write('vault-v2-icons', i, { password: 'v2-иконки' });

  // 4. Резервные коды (ADR 0012): один использован, удалённая запись без кодов.
  const b = Vault.create(s, 'v3-коды', KDF, now);
  const backupCodes = [{ code: '1234 5678', used: true }, { code: 'a1b2c-3d4e5', used: false }];
  b.add({ title: 'С кодами', totp: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP', backupCodes });
  b.add({ title: 'Без кодов' });
  b.delete(b.add({ title: 'temp', backupCodes }).id);
  write('vault-v3-backup-codes', b, { password: 'v3-коды' });

  // 5. Корзина (ADR 0013): две записи (одна из удалённой папки, с кодами), живая и tombstone. now — часы, по которым проверяется файл.
  let day = 0;
  const DAY = 24 * 3600 * 1000;
  const c = Vault.create(s, 'v4-корзина', KDF, () => 1_765_000_000_000 + day * DAY);
  const gone = c.addFolder('Старое');
  c.add({ title: 'Живая' });
  const first = c.add({ title: 'Раньше', username: 'me', password: 'p@ss', folderId: gone.id, totp: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP', backupCodes });
  const second = c.add({ title: 'Позже', notes: 'строка 1\nстрока 2' });
  c.delete(c.add({ title: 'temp' }).id);
  c.deleteFolder(gone.id);
  day = 1; c.trash(first.id);
  day = 5; c.trash(second.id);
  const expired = Vault.open(s, c.save(), 'v4-корзина', () => 1_765_000_000_000 + (day + TRASH_DAYS) * DAY);
  expired.expireTrash();
  write('vault-v4-trash', c, { password: 'v4-корзина', now: 1_765_000_000_000 + 6 * DAY, trash: [second.id, first.id],
    afterExpiry: { now: 1_765_000_000_000 + (day + TRASH_DAYS) * DAY, entries: expired.allEntries } });
}

main().catch(e => { console.error(e); process.exit(1); });
