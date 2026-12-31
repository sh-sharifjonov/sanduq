// Слияние, после которого в Drive уже лежит ровно наш результат, ничего не загружает (SYNC.md, «Загрузка после слияния»):
// иначе два открытых клиента по кругу вызывают загрузки друг друга и расходуют ревизии Drive.
import { Vault } from '../../core/src/sanduq';
import type { RemoteFileInfo } from '../src/syncTypes';
import { Device, FAST_KDF, FakeRemoteStorage, PASSWORD, entry, sodiumReady, titlesIn } from './syncHelpers';

const NEW_PASSWORD = 'новый-пароль-2';

async function twoDevices() {
  const drive = new FakeRemoteStorage();
  const a = await Device.create(drive, PASSWORD);
  await a.edit((v) => v.add(entry('Mail')));
  await a.sync();
  const b = await Device.openFromDrive(drive, PASSWORD);
  return { drive, a, b };
}

/** Оба клиента синхронизируются по очереди (таймер 5 минут): ни одной загрузки, данные одинаковы. */
async function expectQuiet(drive: FakeRemoteStorage, ...devices: Device[]) {
  const uploads = drive.uploadCalls;
  for (let i = 0; i < 3; i++) for (const d of devices) await d.sync();
  expect(drive.uploadCalls).toBe(uploads);
  for (const d of devices) {
    expect((await d.sync()).status).toBe('upToDate');
    expect(d.local.state).toMatchObject({ dirty: false, remoteFileId: drive.fileId, lastSyncedVersion: drive.version });
    expect(d.vault.allEntries).toEqual(devices[0]!.vault.allEntries);
    expect(d.vault.allFolders).toEqual(devices[0]!.vault.allFolders);
  }
}

describe('SyncEngine: слияние без лишних загрузок', () => {
  test('одна правка — одна загрузка: другой клиент её принимает и ничего не пишет в Drive', async () => {
    const { drive, a, b } = await twoDevices();
    const uploads = drive.uploadCalls;
    await a.edit((v) => v.add(entry('Wi-Fi')));
    expect((await a.sync()).status).toBe('uploaded');

    expect((await b.sync()).status).toBe('merged');   // vault изменился — UI обновляется по этому итогу
    expect(b.titles).toEqual(['Mail', 'Wi-Fi']);
    expect(await b.localTitles(PASSWORD)).toEqual(['Mail', 'Wi-Fi']);
    expect(drive.uploadCalls).toBe(uploads + 1);
    await expectQuiet(drive, a, b);
    expect(drive.revisions).toHaveLength(2);
  });

  test('правки с обеих сторон — по загрузке на клиента, затем тишина', async () => {
    const { drive, a, b } = await twoDevices();
    const uploads = drive.uploadCalls;
    await a.edit((v) => v.add(entry('From A')));
    await b.edit((v) => v.add(entry('From B')));
    await a.sync();
    expect((await b.sync()).status).toBe('merged');
    expect((await a.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 2);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('From A,From B,Mail');
    await expectQuiet(drive, a, b);
  });

  test('правка, затёртая гонкой, возвращается в Drive, хотя dirty уже снят', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.add(entry('From A')));
    await b.edit((v) => v.add(entry('From B')));
    drive.before.set('upload', async () => { await b.sync(); });
    await a.sync();   // поверх загрузки B
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('From A,Mail');
    expect(b.local.state.dirty).toBe(false);

    const uploads = drive.uploadCalls;
    expect((await b.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('From A,From B,Mail');
    await expectQuiet(drive, a, b);
  });

  // Локально есть то, чего нет в Drive, а в Drive — чужая правка: слияние обязано загрузить.
  const localChanges: Array<[string, (v: Vault) => void]> = [
    ['правка записи', (v) => v.update({ ...v.entriesList[0]!, password: 'p2' })],
    ['tombstone', (v) => v.delete(v.entriesList[0]!.id)],
    ['папка', (v) => v.addFolder('Работа')],
    ['отметка загрузки иконки', (v) => v.setIcon('mail.example.com', null)],
    ['резервный код: файл станет v3', (v) => v.update({ ...v.entriesList[0]!, backupCodes: [{ code: '1234', used: false }] })],
  ];
  test.each(localChanges)('в Drive нет локального изменения (%s) — загрузка', async (_n, change) => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.update({ ...v.entriesList[0]!, url: 'https://mail.example.com' }));
    await a.sync();
    await b.sync();
    await a.edit((v) => v.add(entry('Other')));
    await a.sync();
    await b.edit(change);
    const uploads = drive.uploadCalls;

    expect((await b.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    const inDrive = Vault.open(await sodiumReady(), drive.json!, PASSWORD);
    expect(inDrive.allEntries).toEqual(b.vault.allEntries);
    expect(inDrive.allFolders).toEqual(b.vault.allFolders);
    await expectQuiet(drive, a, b);
  });

  test('резервные коды и папки приняты целиком: файл v3 не перезаписывается', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => {
      const f = v.addFolder('Работа');
      v.add({ title: 'С кодами', folderId: f.id, backupCodes: [{ code: '1234', used: true }] });
      v.delete(v.entriesList.find((e) => e.title === 'Mail')!.id);
    });
    await a.sync();
    expect(JSON.parse(drive.json!).version).toBe(3);
    const file = drive.json;
    expect((await b.sync()).status).toBe('merged');
    expect(drive.json).toBe(file);
    await expectQuiet(drive, a, b);
  });

  test('пароль сменили здесь, чужая правка под старым ключом — загрузка нашего конверта', async () => {
    const { drive, a, b } = await twoDevices();
    await b.edit((v) => v.add(entry('Wi-Fi')));
    await b.sync();
    a.vault.rotate(NEW_PASSWORD, null);
    a.vault.tryMergeFrom(drive.json!);   // записи уже одинаковы: отличается только конверт
    await a.engine.saveRotated(a.vault, true);
    const uploads = drive.uploadCalls;

    expect((await a.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    expect(JSON.parse(drive.json!).kid).toBe(a.vault.keyId);
    expect(drive.revisions).toHaveLength(1);   // ревизии под прежним паролем удалены после настоящей загрузки
    expect(await titlesIn(drive.json!, NEW_PASSWORD)).toBe('Mail,Wi-Fi');
  });

  test('пароль сменили на другом устройстве: после ввода ничего своего нет — загрузки нет', async () => {
    const { drive, a, b } = await twoDevices();
    a.vault.rotate(NEW_PASSWORD, null);
    await a.engine.saveRotated(a.vault, false);
    await a.sync();
    const file = drive.json!;
    const r = await b.sync();
    expect(r.status).toBe('needsPassword');

    expect((await b.engine.mergeWithPassword(b.vault, r.remoteJson!, NEW_PASSWORD)).status).toBe('merged');
    expect(drive.json).toBe(file);
    expect(b.vault.keyId).toBe(a.vault.keyId);
    expect(await b.localTitles(NEW_PASSWORD)).toEqual(['Mail']);
    await expectQuiet(drive, a, b);
  });

  test('загрузка ротации прошла, а ответ потерян: отметку ставит только настоящая повторная загрузка', async () => {
    const { drive, a } = await twoDevices();
    a.vault.rotate(NEW_PASSWORD, null);
    await a.engine.saveRotated(a.vault, true);
    const upload = drive.upload.bind(drive);
    drive.upload = async (json: string, existing: RemoteFileInfo | null) => {
      drive.upload = upload;
      await upload(json, existing);
      throw new TypeError('Network request failed');
    };
    expect((await a.sync()).status).toBe('offline');
    expect(a.local.state.rotation).toEqual({ uploadedAt: null, purge: true });
    const uploads = drive.uploadCalls;

    expect((await a.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    expect(drive.revisions).toHaveLength(1);   // старый пароль больше ничего не открывает
    expect(a.local.state.rotation).toBeNull();
    await expectQuiet(drive, a);
  });

  test('ответ обычной загрузки потерян — повторной загрузки нет, dirty снят', async () => {
    const { drive, a } = await twoDevices();
    await a.edit((v) => v.add(entry('Wi-Fi')));
    const upload = drive.upload.bind(drive);
    drive.upload = async (json: string, existing: RemoteFileInfo | null) => {
      drive.upload = upload;
      await upload(json, existing);
      throw new TypeError('Network request failed');
    };
    expect((await a.sync()).status).toBe('offline');
    expect(a.local.state.dirty).toBe(true);
    const uploads = drive.uploadCalls;
    expect((await a.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads);
    await expectQuiet(drive, a);
  });

  test('в Drive файл v1: слияние записывает его в текущем формате', async () => {
    const sodium = await sodiumReady();
    const v1 = JSON.stringify(v1File(sodium));
    const drive = new FakeRemoteStorage();
    drive.writeExternally(v1);
    const a = await Device.openFromDrive(drive, PASSWORD);
    drive.writeExternally(v1);   // новая версия файла, данные те же
    const uploads = drive.uploadCalls;
    expect((await a.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    expect(JSON.parse(drive.json!).version).toBe(2);
    await expectQuiet(drive, a);
  });

  test('два клиента одновременно перешли с v1 на разные kid — сходятся на одном и затихают', async () => {
    const sodium = await sodiumReady();
    const drive = new FakeRemoteStorage();
    drive.writeExternally(JSON.stringify(v1File(sodium)));
    const a = await Device.openFromDrive(drive, PASSWORD);
    const b = await Device.openFromDrive(drive, PASSWORD);
    expect(a.vault.keyId).not.toBe(b.vault.keyId);
    await a.edit((v) => v.add(entry('A')));
    await b.edit((v) => v.add(entry('B')));
    for (let i = 0; i < 2; i++) { await a.sync(); await b.sync(); }
    expect(a.vault.keyId).toBe(b.vault.keyId);
    expect(a.titles).toEqual(['A', 'B', 'v1']);
    await expectQuiet(drive, a, b);
  });
});

describe('SyncEngine: порядок записей и папок не вызывает загрузок по кругу', () => {
  test('клиенты добавляли записи и папки в разном порядке, часы расходятся — файл один и тот же', async () => {
    const { drive, a, b } = await twoDevices();
    const t = Date.now();
    const clock = jest.spyOn(Date, 'now');
    const at = (ms: number) => clock.mockReturnValue(ms);
    try {
      at(t + 5000); await a.edit((v) => { v.add(entry('A1')); v.addFolder('A1'); });
      at(t + 1000); await a.edit((v) => { v.add(entry('A2')); v.addFolder('A2'); });
      // Одинаковый createdAt: порядок решает id.
      at(t + 1000); await b.edit((v) => { v.add(entry('B1')); v.addFolder('B1'); });
      at(t - 9000); await b.edit((v) => { v.add(entry('B2')); v.addFolder('B2'); });
      at(t + 9000);
      await a.sync(); await b.sync(); await a.sync();
      expect(a.titles).toEqual(['A1', 'A2', 'B1', 'B2', 'Mail']);
      expect(a.vault.sameContent(a.vault.save(), b.vault.save())).toBe(true);
      await expectQuiet(drive, a, b);
    } finally { clock.mockRestore(); }
  });

  test('файл с другим порядком записей и полей (чужая реализация): одна загрузка приводит его к общему виду', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => { v.add(entry('Wi-Fi')); v.addFolder('Дом'); v.addFolder('Работа'); });
    await a.sync();
    await b.sync();
    const reversed = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).reverse()) as T;
    const foreign = Vault.open(await sodiumReady(), drive.json!, PASSWORD);
    const { allEntries, allFolders } = foreign;
    Object.defineProperty(foreign, 'allEntries', { get: () => [...allEntries].reverse().map(reversed) });
    Object.defineProperty(foreign, 'allFolders', { get: () => [...allFolders].reverse().map(reversed) });
    drive.writeExternally(foreign.save());
    const uploads = drive.uploadCalls;
    await a.sync();
    await b.sync();
    expect(drive.uploadCalls).toBe(uploads + 1);
    await expectQuiet(drive, a, b);
  });

  test('случайные правки двух клиентов: после обмена всегда тишина', async () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
    const { drive, a, b } = await twoDevices();
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now');
    const change = (v: Vault) => {
      const e = v.entriesList[rnd(Math.max(1, v.entriesList.length))];
      const f = v.foldersList[rnd(Math.max(1, v.foldersList.length))];
      switch (rnd(7)) {
        case 0: v.add({ title: 'n', url: 'https://mail.example.com', folderId: f?.id ?? '' }); break;
        case 1: v.addFolder('f'); break;
        case 2: if (e) v.update({ ...e, password: `p${rnd(3)}` }); break;
        case 3: if (e) v.delete(e.id); break;
        case 4: if (f) v.deleteFolder(f.id); break;
        case 5: if (e) v.update({ ...e, backupCodes: rnd(2) ? [{ code: 'c', used: rnd(2) === 1 }] : [] }); break;
        default: v.setIcon('mail.example.com', null);
      }
    };
    try {
      for (let round = 0; round < 25; round++) {
        for (let i = 0; i < 6; i++) {
          clock.mockReturnValue(start + round * 10 + rnd(10));   // частые совпадения updatedAt
          await (rnd(2) ? a : b).edit(change);
        }
        await a.sync(); await b.sync(); await a.sync();
        await expectQuiet(drive, a, b);
      }
    } finally { clock.mockRestore(); }
  });
});

describe('SyncEngine: слияние без загрузки и одновременные правки', () => {
  test('правка во время скачивания попадает в сравнение и загружается', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    drive.before.set('download', () => b.edit((v) => v.add(entry('Bank'))));
    expect((await b.sync()).status).toBe('merged');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Bank,Mail,Wi-Fi');
    expect(b.local.state.dirty).toBe(false);
  });

  test('правка сразу после сравнения остаётся dirty и уходит следующим синком', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    const uploads = drive.uploadCalls;
    // Локальная запись результата слияния — под замком; правка и её saveLocal приходят, пока она идёт.
    const write = b.local.write.bind(b.local);
    let edit: Promise<void> | undefined;
    b.local.write = async (json) => {
      b.local.write = write;
      edit = b.edit((v) => v.add(entry('Bank')));
      await write(json);
    };
    expect((await b.sync()).status).toBe('merged');
    await edit;
    expect(drive.uploadCalls).toBe(uploads);
    expect(b.local.state).toMatchObject({ dirty: true, lastSyncedVersion: drive.version });
    expect(await b.engine.discardLocalIfClean()).toBe(false);
    expect((await b.sync()).status).toBe('uploaded');
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Bank,Mail,Wi-Fi');
  });

  test('ротация во время слияния без загрузки: отметка ждёт настоящей загрузки', async () => {
    const { drive, a, b } = await twoDevices();
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    const next = Vault.open(await sodiumReady(), b.vault.save(), PASSWORD);
    next.rotate(NEW_PASSWORD, null);
    const write = b.local.write.bind(b.local);
    let rotation: Promise<void> | undefined;
    b.local.write = async (json) => {
      b.local.write = write;
      rotation = b.engine.saveRotated(next, true, b.vault);
      await write(json);
    };
    await b.sync();
    await rotation;
    expect(b.local.state).toMatchObject({ dirty: true, rotation: { uploadedAt: null, purge: true } });
    expect(drive.revisions).toHaveLength(2);
    expect((await b.engine.sync(next)).status).toBe('uploaded');
    expect(drive.revisions).toHaveLength(1);
  });

  test('«только Drive»: после слияния без загрузки локальная копия удаляется', async () => {
    const { drive, a, b } = await twoDevices();
    Object.assign(b.local, { deleteVault: async () => { b.local.vault = null; } });
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    expect((await b.sync()).status).toBe('merged');
    expect(b.local.vault).not.toBeNull();
    expect(await b.engine.discardLocalIfClean()).toBe(true);
    expect(b.local.vault).toBeNull();
    await expectQuiet(drive, a, b);
  });
});

describe('SyncEngine: лишние файлы и слияние без загрузки', () => {
  /** В Drive основной файл и один лишний с содержимым `json`. */
  function withDuplicate(drive: FakeRemoteStorage, json: string) {
    const files = new Map([['dup', json]]);
    return Object.assign(drive, {
      files,
      listDuplicates: async () => [...files.keys()].map((fileId) => ({ fileId, version: 1, modifiedTime: 0 })),
      downloadDuplicate: async (id: string) => files.get(id)!,
      deleteDuplicate: async (id: string) => { files.delete(id); },
    });
  }

  test('содержимое лишнего уже в основном файле — он удаляется без загрузки', async () => {
    const { drive, a, b } = await twoDevices();
    const dup = b.vault.save();
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    const { files } = withDuplicate(drive, dup);
    const uploads = drive.uploadCalls;
    expect((await b.sync()).status).toBe('merged');
    expect(files.size).toBe(0);
    expect(drive.uploadCalls).toBe(uploads);
    await expectQuiet(drive, a, b);
  });

  test('в лишнем есть своё — удаляется только после загрузки в основной', async () => {
    const { drive, a, b } = await twoDevices();
    const other = Vault.open(await sodiumReady(), b.vault.save(), PASSWORD);
    other.add(entry('Из лишнего'));
    await a.edit((v) => v.add(entry('Wi-Fi')));
    await a.sync();
    const { files } = withDuplicate(drive, other.save());
    drive.before.set('upload', async () => { expect(files.size).toBe(1); });
    const uploads = drive.uploadCalls;
    expect((await b.sync()).status).toBe('merged');
    expect(drive.uploadCalls).toBe(uploads + 1);
    expect(files.size).toBe(0);
    expect(await titlesIn(drive.json!, PASSWORD)).toBe('Mail,Wi-Fi,Из лишнего');
    await expectQuiet(drive, a, b);
  });
});

/** Файл формата v1 (VAULT_FORMAT.md, v1): ядро его только читает. */
function v1File(s: Awaited<ReturnType<typeof sodiumReady>>) {
  const b64 = (b: Uint8Array) => s.to_base64(b, s.base64_variants.ORIGINAL);
  const seal = (plain: Uint8Array, aad: string, key: Uint8Array) => {
    const nonce = s.randombytes_buf(24);
    return { nonce: b64(nonce), ct: b64(s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, s.from_string(aad), null, nonce, key)) };
  };
  const salt = s.randombytes_buf(16);
  const key = s.randombytes_buf(32);
  const kdf = { alg: 'argon2id13', ...FAST_KDF, salt: b64(salt) };
  const kek = s.crypto_pwhash(32, s.from_string(PASSWORD.normalize('NFC')), salt, kdf.ops, kdf.mem, s.crypto_pwhash_ALG_ARGON2ID13);
  const header = `sanduq/1/argon2id13/${kdf.ops}/${kdf.mem}/${kdf.salt}`;
  const payload = { schema: 1, entries: [{ id: '00000000-0000-4000-8000-000000000001', title: 'v1', createdAt: 1, updatedAt: 1, deleted: false }] };
  return { format: 'sanduq', version: 1, kdf, key: seal(key, header + '/key', kek), data: seal(s.from_string(JSON.stringify(payload)), header + '/data', key) };
}
