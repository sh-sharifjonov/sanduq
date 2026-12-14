/**
 * Sanduq — ядро формата v1 для JS/TS (Android на React Native).
 * Контракт: docs/VAULT_FORMAT.md. Читает файлы прежнего C#-ядра (Sanduq.Core, удалено на L1): test-vectors/vault-from-csharp*.
 *
 * Работает с любой реализацией libsodium с API libsodium.js:
 *   - React Native: `react-native-libsodium`
 *   - Node/тесты:   `libsodium-wrappers-sumo` (обычный wrappers не содержит crypto_pwhash)
 */

// ---------- минимальный интерфейс libsodium, который нам нужен ----------
export interface Sodium {
  crypto_pwhash(outLen: number, password: Uint8Array, salt: Uint8Array, ops: number, mem: number, alg: number): Uint8Array;
  crypto_aead_xchacha20poly1305_ietf_encrypt(m: Uint8Array, ad: Uint8Array, nsec: null, npub: Uint8Array, key: Uint8Array): Uint8Array;
  crypto_aead_xchacha20poly1305_ietf_decrypt(nsec: null, c: Uint8Array, ad: Uint8Array, npub: Uint8Array, key: Uint8Array): Uint8Array;
  randombytes_buf(n: number): Uint8Array;
  memzero(b: Uint8Array): void;
  from_string(s: string): Uint8Array;
  to_string(b: Uint8Array): string;
  to_base64(b: Uint8Array, variant: number): string;
  from_base64(s: string, variant: number): Uint8Array;
  base64_variants: { ORIGINAL: number };
  crypto_pwhash_ALG_ARGON2ID13: number;
}

// ---------- константы формата ----------
export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;
export const TAG_BYTES = 16;
export const SALT_BYTES = 16;

export interface KdfParams { ops: number; mem: number }
export const DEFAULT_KDF: KdfParams = { ops: 3, mem: 64 * 1024 * 1024 };
export const KDF_LIMITS = { minOps: 1, maxOps: 10, minMem: 8 * 1024 * 1024, maxMem: 1024 * 1024 * 1024 };

export interface VaultEnvelope {
  format: 'sanduq';
  version: 1;
  kdf: { alg: 'argon2id13'; ops: number; mem: number; salt: string };
  key: { nonce: string; ct: string };
  data: { nonce: string; ct: string };
}

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  /** Id папки или '' (корень). Как в файле — эффективная папка: resolveFolders(...).folderOf. */
  folderId: string;
  notes: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

/** Папка (VAULT_FORMAT.md §4.1). */
export interface VaultFolder {
  id: string;
  name: string;
  /** Id родителя или '' (корень). Как в файле — эффективный родитель: resolveFolders(...).parents. */
  parentId: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

/** Узел эффективного дерева папок. depth: 1 — папка в корне. */
export interface FolderNode {
  folder: VaultFolder;
  depth: number;
  children: FolderNode[];
  /** Живые записи непосредственно в папке. */
  entryCount: number;
  /** Живые записи в папке и во всех подпапках. */
  totalEntryCount: number;
}

export const MAX_FOLDER_DEPTH = 8;
export const MAX_FOLDER_NAME_LENGTH = 64;
export const MAX_TAG_LENGTH = 32;

/** Результат Vault.tryMergeFrom. */
export type MergeOutcome =
  /** Удалённый файл слит без пароля. */
  | 'merged'
  /** Ключ обёрнут неизвестным паролем (сменили на другом устройстве или чужое хранилище). Ничего не изменено. */
  | 'passwordChangedElsewhere';

export class VaultFormatError extends Error {}
export class WrongPasswordError extends Error {
  constructor() { super('Wrong master password or the vault file is corrupted.'); }
}

// ---------- вспомогательное ----------
const header = (e: VaultEnvelope) =>
  `sanduq/${e.version}/${e.kdf.alg}/${e.kdf.ops}/${e.kdf.mem}/${e.kdf.salt}`;

function validKdf(k: KdfParams): boolean {
  return Number.isInteger(k.ops) && Number.isInteger(k.mem)
    && k.ops >= KDF_LIMITS.minOps && k.ops <= KDF_LIMITS.maxOps
    && k.mem >= KDF_LIMITS.minMem && k.mem <= KDF_LIMITS.maxMem;
}

/**
 * Нормализация тегов (§4.1): trim, toLowerCase, без пустых, длиннее MAX_TAG_LENGTH и дублей;
 * порядок первого вхождения сохраняется. Как VaultEntry.NormalizeTags в C#.
 */
export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const t = String(raw ?? '').trim().toLowerCase();
    if (t.length > 0 && t.length <= MAX_TAG_LENGTH && !seen.has(t)) { seen.add(t); out.push(t); }
  }
  return out;
}

function normalizeEntry(e: Partial<VaultEntry>): VaultEntry {
  return {
    id: String(e.id ?? '').toLowerCase(),
    title: e.title ?? '', username: e.username ?? '', password: e.password ?? '',
    url: e.url ?? '', folderId: String(e.folderId ?? '').toLowerCase(), notes: e.notes ?? '',
    tags: normalizeTags(e.tags),
    createdAt: e.createdAt ?? 0, updatedAt: e.updatedAt ?? 0, deleted: e.deleted === true,
  };
}

function normalizeFolder(f: Partial<VaultFolder>): VaultFolder {
  return {
    id: String(f.id ?? '').toLowerCase(), name: f.name ?? '', parentId: String(f.parentId ?? '').toLowerCase(),
    createdAt: f.createdAt ?? 0, updatedAt: f.updatedAt ?? 0, deleted: f.deleted === true,
  };
}

/** Проверка имени папки: обрезка краёв, 1–64 символа, без «/». Возвращает обрезанное имя. */
export function validateFolderName(name: string): string {
  const n = (name ?? '').trim();
  if (n.length === 0 || n.length > MAX_FOLDER_NAME_LENGTH) throw new RangeError(`Folder name must be 1–${MAX_FOLDER_NAME_LENGTH} characters.`);
  if (n.includes('/')) throw new RangeError("Folder name must not contain '/'.");
  return n;
}

/** Строка для сравнения при поиске: NFC (как пароль) и нижний регистр — как SearchKey в C#. */
export function searchKey(s: string | null | undefined): string {
  return String(s ?? '').normalize('NFC').toLowerCase();
}

/** Ординальное сравнение (UTF-16 code units) — как string.CompareOrdinal в C#. */
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const sortEntries = <T extends { createdAt: number; id: string }>(list: T[]): T[] =>
  list.sort((a, b) => a.createdAt - b.createdAt || ordinal(a.id, b.id));

// ---------- эффективное расположение папок (§4.1) ----------
export interface ResolvedFolders {
  /** Живая папка → эффективный родитель ('' — корень). */
  readonly parents: ReadonlyMap<string, string>;
  /** Живая папка → уровень (1..MAX_FOLDER_DEPTH). */
  readonly depths: ReadonlyMap<string, number>;
  isLive(id: string): boolean;
  /** Эффективная папка записи по её folderId (правило 4): живая папка или ''. */
  folderOf(folderId: string): string;
  /** Живые папки от корня до эффективной папки folderId включительно. */
  pathOf(folderId: string): string[];
  /** id равна ancestorId или лежит в её поддереве. */
  isSelfOrDescendant(id: string, ancestorId: string): boolean;
}

/** Правило 1/4: от start вверх до первой живой папки; иначе '' (корень). */
function firstLiveFolder(all: ReadonlyMap<string, VaultFolder>, start: string): string {
  const seen = new Set<string>();
  let cur = String(start ?? '').toLowerCase();
  while (cur !== '') {
    const f = all.get(cur);
    if (!f) return '';
    if (!f.deleted) return cur;
    if (seen.has(cur)) return '';   // цикл из удалённых папок
    seen.add(cur);
    cur = f.parentId;
  }
  return '';
}

/** Чистая функция §4.1 — та же логика, что FolderResolver в C#. В файл ничего не пишет. */
export function resolveFolders(folders: readonly Partial<VaultFolder>[]): ResolvedFolders {
  const all = new Map<string, VaultFolder>();
  for (const raw of folders) { const f = normalizeFolder(raw); all.set(f.id, f); }
  const live = [...all.values()].filter(f => !f.deleted).map(f => f.id).sort(ordinal);

  // Правило 1: первый живой предок (может оказаться самой папкой — цикл длины 1).
  const parent = new Map<string, string>();
  for (const id of live) parent.set(id, firstLiveFolder(all, all.get(id)!.parentId));

  // Правило 2: в каждом цикле папка с наименьшим id становится корневой.
  const state = new Map<string, 1 | 2>();   // 1 — на текущем пути, 2 — готово
  for (const start of live) {
    const path: string[] = [];
    let cur = start;
    while (cur !== '' && !state.has(cur)) { state.set(cur, 1); path.push(cur); cur = parent.get(cur)!; }
    if (cur !== '' && state.get(cur) === 1) {
      const cycle = path.slice(path.indexOf(cur));
      parent.set(cycle.reduce((m, x) => (ordinal(x, m) < 0 ? x : m)), '');
    }
    for (const p of path) state.set(p, 2);
  }

  // Правило 3: глубже MAX_FOLDER_DEPTH — на последнем уровне, под предком уровня MAX_FOLDER_DEPTH - 1.
  const rawDepth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const chain: string[] = [];
    let cur = id;
    while (cur !== '' && !rawDepth.has(cur)) { chain.push(cur); cur = parent.get(cur)!; }
    let d = cur === '' ? 0 : rawDepth.get(cur)!;
    for (let i = chain.length - 1; i >= 0; i--) rawDepth.set(chain[i], ++d);
    return rawDepth.get(id)!;
  };

  const parents = new Map<string, string>();
  const depths = new Map<string, number>();
  for (const id of live) {
    const d = depthOf(id);
    if (d <= MAX_FOLDER_DEPTH) { parents.set(id, parent.get(id)!); depths.set(id, d); continue; }
    let anc = id;
    for (let i = 0; i < d - (MAX_FOLDER_DEPTH - 1); i++) anc = parent.get(anc)!;
    parents.set(id, anc);
    depths.set(id, MAX_FOLDER_DEPTH);
  }

  const folderOf = (folderId: string) => firstLiveFolder(all, folderId);
  return {
    parents, depths, folderOf,
    isLive: id => parents.has(String(id ?? '').toLowerCase()),
    pathOf(folderId) {
      const path: string[] = [];
      for (let cur = folderOf(folderId); cur !== ''; cur = parents.get(cur)!) path.push(cur);
      return path.reverse();
    },
    isSelfOrDescendant(id, ancestorId) {
      for (let cur = id; cur !== ''; cur = parents.get(cur)!) if (cur === ancestorId) return true;
      return false;
    },
  };
}

// ---------- слияние (раздел 5) ----------
const tieKey = (e: VaultEntry) => [e.title, e.username, e.password, e.url, e.notes, e.folderId].join('\u0000');
const folderTieKey = (f: VaultFolder) => [f.name, f.parentId].join('\u0000');

export function pick(a: VaultEntry, b: VaultEntry): VaultEntry {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (a.deleted !== b.deleted) return a.deleted ? a : b;
  return ordinal(tieKey(a), tieKey(b)) >= 0 ? a : b;
}

export function mergeEntries(local: VaultEntry[], remote: VaultEntry[]): VaultEntry[] {
  const map = new Map<string, VaultEntry>();
  for (const raw of [...local, ...remote]) {
    const e = normalizeEntry(raw);
    const existing = map.get(e.id);
    map.set(e.id, existing ? pick(existing, e) : e);
  }
  return sortEntries([...map.values()]);
}

/** §5.2: те же правила, ключ ничьей — name + parentId. Коммутативен. */
export function pickFolder(a: VaultFolder, b: VaultFolder): VaultFolder {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (a.deleted !== b.deleted) return a.deleted ? a : b;
  return ordinal(folderTieKey(a), folderTieKey(b)) >= 0 ? a : b;
}

export function mergeFolders(local: VaultFolder[], remote: VaultFolder[]): VaultFolder[] {
  const map = new Map<string, VaultFolder>();
  for (const raw of [...local, ...remote]) {
    const f = normalizeFolder(raw);
    const existing = map.get(f.id);
    map.set(f.id, existing ? pickFolder(existing, f) : f);
  }
  return sortEntries([...map.values()]);
}

// ---------- генератор паролей (SECURITY.md §5) ----------
export interface PasswordOptions {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
  /** Исключить похожие символы Il1O0. */
  excludeSimilar: boolean;
}

export const PASSWORD_LIMITS = { minLength: 8, maxLength: 128 } as const;
export const DEFAULT_PASSWORD_OPTIONS: Readonly<PasswordOptions> = {
  length: 20, lowercase: true, uppercase: true, digits: true, symbols: true, excludeSimilar: false,
};
export const PASSWORD_CHARS = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?',
  similar: 'Il1O0',
} as const;

/** Выбранные наборы с учётом excludeSimilar. */
export function passwordCharSets(options: Partial<PasswordOptions> = {}): string[] {
  const o = { ...DEFAULT_PASSWORD_OPTIONS, ...options };
  const sets: string[] = [];
  if (o.lowercase) sets.push(PASSWORD_CHARS.lowercase);
  if (o.uppercase) sets.push(PASSWORD_CHARS.uppercase);
  if (o.digits) sets.push(PASSWORD_CHARS.digits);
  if (o.symbols) sets.push(PASSWORD_CHARS.symbols);
  return o.excludeSimilar ? sets.map(set => [...set].filter(c => !PASSWORD_CHARS.similar.includes(c)).join('')) : sets;
}

function validatePasswordOptions(o: PasswordOptions): void {
  if (!Number.isInteger(o.length) || o.length < PASSWORD_LIMITS.minLength || o.length > PASSWORD_LIMITS.maxLength)
    throw new RangeError(`Length must be ${PASSWORD_LIMITS.minLength}–${PASSWORD_LIMITS.maxLength}.`);
  if (!(o.lowercase || o.uppercase || o.digits || o.symbols))
    throw new RangeError('At least one character set must be selected.');
}

/** Оценка энтропии в битах: длина × log2(размер алфавита). */
export function passwordEntropyBits(options: Partial<PasswordOptions> = {}): number {
  const o = { ...DEFAULT_PASSWORD_OPTIONS, ...options };
  validatePasswordOptions(o);
  return o.length * Math.log2(passwordCharSets(o).join('').length);
}

/** Равномерное целое [0, n) из CSPRNG: rejection sampling по 32-битным значениям, без смещения от % n. */
function uniformInt(s: Sodium, n: number): number {
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);   // наибольшее кратное n, не превышающее 2^32
  for (;;) {
    const b = s.randombytes_buf(4);
    const v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
    s.memzero(b);
    if (v < limit) return v % n;
  }
}

/**
 * Генератор паролей. Гарантия «хотя бы один символ из каждого набора» — отбраковкой: пароль без
 * какого-то набора генерируется заново, результат равномерен среди всех допустимых паролей.
 * Та же логика — PasswordGenerator.Generate в C#.
 */
export function generatePassword(s: Sodium, options: Partial<PasswordOptions> = {}): string {
  const o = { ...DEFAULT_PASSWORD_OPTIONS, ...options };
  validatePasswordOptions(o);
  const sets = passwordCharSets(o);
  const alphabet = sets.join('');
  for (;;) {
    const chars: string[] = [];
    for (let i = 0; i < o.length; i++) chars.push(alphabet[uniformInt(s, alphabet.length)]);
    if (sets.every(set => chars.some(c => set.includes(c)))) return chars.join('');
  }
}

// ---------- хранилище ----------
export class Vault {
  private constructor(
    private readonly sodium: Sodium,
    private vaultKey: Uint8Array,
    private envelope: VaultEnvelope,
    private entries: Map<string, VaultEntry>,
    private folders: Map<string, VaultFolder>,
    private readonly now: () => number,
  ) {}

  /** Прежние заголовки (до changePassword / mergeFrom): файл с таким — наша же старая версия. */
  private previousEnvelopes: VaultEnvelope[] = [];

  // --- криптография ---
  private static b64 = (s: Sodium, b: Uint8Array) => s.to_base64(b, s.base64_variants.ORIGINAL);
  private static unb64(s: Sodium, str: unknown, expectedLen?: number): Uint8Array {
    let out: Uint8Array;
    try { out = s.from_base64(String(str ?? ''), s.base64_variants.ORIGINAL); }
    catch { throw new VaultFormatError('Invalid base64.'); }
    if (expectedLen !== undefined && out.length !== expectedLen) throw new VaultFormatError('Bad field length.');
    return out;
  }

  private static deriveKek(s: Sodium, password: string, salt: Uint8Array, kdf: KdfParams): Uint8Array {
    const pwd = s.from_string(password.normalize('NFC'));
    try { return s.crypto_pwhash(KEY_BYTES, pwd, salt, kdf.ops, kdf.mem, s.crypto_pwhash_ALG_ARGON2ID13); }
    finally { s.memzero(pwd); }
  }

  private static wrapKey(s: Sodium, vaultKey: Uint8Array, password: string, kdf: KdfParams): VaultEnvelope {
    if (!validKdf(kdf)) throw new VaultFormatError('KDF parameters out of range.');
    const salt = s.randombytes_buf(SALT_BYTES);
    const env: VaultEnvelope = {
      format: 'sanduq', version: 1,
      kdf: { alg: 'argon2id13', ops: kdf.ops, mem: kdf.mem, salt: Vault.b64(s, salt) },
      key: { nonce: '', ct: '' }, data: { nonce: '', ct: '' },
    };
    const kek = Vault.deriveKek(s, password, salt, kdf);
    try {
      const nonce = s.randombytes_buf(NONCE_BYTES);
      const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(vaultKey, s.from_string(header(env) + '/key'), null, nonce, kek);
      env.key = { nonce: Vault.b64(s, nonce), ct: Vault.b64(s, ct) };
      return env;
    } finally { s.memzero(kek); }
  }

  private static parse(s: Sodium, json: string): VaultEnvelope {
    let e: any;
    try { e = JSON.parse(json); } catch { throw new VaultFormatError('Invalid JSON.'); }
    if (e?.format !== 'sanduq') throw new VaultFormatError('Not a sanduq file.');
    if (e.version !== 1) throw new VaultFormatError(`Unsupported version ${e.version}.`);
    if (e.kdf?.alg !== 'argon2id13') throw new VaultFormatError('Unsupported KDF.');
    if (!validKdf({ ops: e.kdf.ops, mem: e.kdf.mem })) throw new VaultFormatError('KDF parameters out of range.');
    Vault.unb64(s, e.kdf.salt, SALT_BYTES);
    Vault.unb64(s, e.key?.nonce, NONCE_BYTES);
    Vault.unb64(s, e.key?.ct, KEY_BYTES + TAG_BYTES);
    Vault.unb64(s, e.data?.nonce, NONCE_BYTES);
    if (Vault.unb64(s, e.data?.ct).length < TAG_BYTES) throw new VaultFormatError('Bad data ciphertext.');
    // Только проверенные поля: прочие поля конверта не защищены AEAD и не должны попасть в наш save() (как в C#).
    return {
      format: 'sanduq', version: 1,
      kdf: { alg: 'argon2id13', ops: e.kdf.ops, mem: e.kdf.mem, salt: String(e.kdf.salt) },
      key: { nonce: String(e.key.nonce), ct: String(e.key.ct) },
      data: { nonce: String(e.data.nonce), ct: String(e.data.ct) },
    };
  }

  // --- публичный API ---
  static create(s: Sodium, password: string, kdf: KdfParams = DEFAULT_KDF, now: () => number = Date.now): Vault {
    const vaultKey = s.randombytes_buf(KEY_BYTES);
    return new Vault(s, vaultKey, Vault.wrapKey(s, vaultKey, password, kdf), new Map(), new Map(), now);
  }

  static open(s: Sodium, json: string, password: string, now: () => number = Date.now): Vault {
    const env = Vault.parse(s, json);
    const kek = Vault.deriveKek(s, password, Vault.unb64(s, env.kdf.salt), env.kdf);
    let vaultKey: Uint8Array;
    try {
      vaultKey = s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, Vault.unb64(s, env.key.ct),
        s.from_string(header(env) + '/key'), Vault.unb64(s, env.key.nonce), kek);
    } catch { throw new WrongPasswordError(); }
    finally { s.memzero(kek); }

    try {
      const { entries, folders } = Vault.decryptData(s, env, vaultKey);
      return new Vault(s, vaultKey, env, entries, folders, now);
    } catch (e) { s.memzero(vaultKey); throw e; }
  }

  /**
   * Открыть уже полученным vault key (биометрическая разблокировка, SECURITY.md §4): пароль и KDF не нужны.
   * Это не изменение формата — ключ тот же, что раскрывает `open`. Ключ копируется (владелец затирает свой буфер сам);
   * неверный ключ → `VaultFormatError` (данные не проходят проверку AEAD).
   */
  static openWithKey(s: Sodium, json: string, key: Uint8Array, now: () => number = Date.now): Vault {
    if (key.length !== KEY_BYTES) throw new VaultFormatError('Invalid vault key length.');
    const env = Vault.parse(s, json);
    const vaultKey = new Uint8Array(key);
    try {
      const { entries, folders } = Vault.decryptData(s, env, vaultKey);
      return new Vault(s, vaultKey, env, entries, folders, now);
    } catch (e) { s.memzero(vaultKey); throw e; }
  }

  /** Копия vault key для защищённого хранилища ОС. Вызывающий обязан затереть её (`memzero`) после использования. */
  exportVaultKey(): Uint8Array {
    this.assertUnlocked();
    return new Uint8Array(this.vaultKey);
  }

  private static decryptData(s: Sodium, env: VaultEnvelope, vaultKey: Uint8Array):
    { entries: Map<string, VaultEntry>; folders: Map<string, VaultFolder> } {
    let plain: Uint8Array;
    try {
      plain = s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, Vault.unb64(s, env.data.ct),
        s.from_string(header(env) + '/data'), Vault.unb64(s, env.data.nonce), vaultKey);
    } catch { throw new VaultFormatError('Vault data is corrupted or was tampered with.'); }

    let payload: any;
    try { payload = JSON.parse(s.to_string(plain)); }
    catch { throw new VaultFormatError('Invalid payload.'); }
    finally { s.memzero(plain); }
    if (payload?.schema !== 1) throw new VaultFormatError(`Unsupported schema ${payload?.schema}.`);

    const entries = new Map<string, VaultEntry>();
    for (const raw of payload.entries ?? []) { const e = normalizeEntry(raw); entries.set(e.id, e); }
    const folders = new Map<string, VaultFolder>();
    for (const raw of payload.folders ?? []) { const f = normalizeFolder(raw); folders.set(f.id, f); }
    return { entries, folders };
  }

  get isLocked() { return this.vaultKey.length === 0; }

  /** Живые записи для UI. */
  get entriesList(): VaultEntry[] { return sortEntries([...this.entries.values()].filter(e => !e.deleted)); }
  /** Все записи, включая tombstones. */
  get allEntries(): VaultEntry[] { return sortEntries([...this.entries.values()]); }

  find(id: string): VaultEntry | undefined {
    const e = this.entries.get(id.toLowerCase());
    return e && !e.deleted ? e : undefined;
  }

  add(draft: Partial<Omit<VaultEntry, 'id' | 'createdAt' | 'updatedAt' | 'deleted'>>): VaultEntry {
    validateTags(draft.tags);
    const t = this.now();
    const e = normalizeEntry({ ...draft, id: uuidV4(this.sodium), createdAt: t, updatedAt: t, deleted: false });
    this.requireFolderOrRoot(e.folderId);
    this.entries.set(e.id, e);
    return e;
  }

  update(changed: VaultEntry): VaultEntry {
    const old = this.entries.get(changed.id.toLowerCase());
    if (!old || old.deleted) throw new Error(`Entry ${changed.id} not found.`);
    validateTags(changed.tags);
    const e = normalizeEntry({ ...changed, id: old.id, createdAt: old.createdAt, deleted: false,
      updatedAt: this.next(old.updatedAt) });
    // Висячую ссылку, пришедшую с синхронизацией, не трогаем; новую — не допускаем.
    if (e.folderId !== old.folderId) this.requireFolderOrRoot(e.folderId);
    this.entries.set(e.id, e);
    return e;
  }

  /** Перенести запись в папку ('' — в корень). */
  moveEntry(entryId: string, folderId: string): VaultEntry {
    const old = this.find(entryId);
    if (!old) throw new Error(`Entry ${entryId} not found.`);
    const target = String(folderId ?? '').toLowerCase();
    this.requireFolderOrRoot(target);
    const e = { ...old, folderId: target, updatedAt: this.next(old.updatedAt) };
    this.entries.set(e.id, e);
    return e;
  }

  /** Живые записи в папке ('' — корень) по эффективному расположению; recursive — с подпапками. */
  entriesIn(folderId: string, recursive: boolean): VaultEntry[] {
    const target = String(folderId ?? '').toLowerCase();
    const r = this.resolve();
    if (target !== '' && !r.isLive(target)) throw new Error(`Folder ${target} not found.`);
    return this.entriesList.filter(e => {
      const f = r.folderOf(e.folderId);
      if (!recursive) return f === target;
      return target === '' || (f !== '' && r.isSelfOrDescendant(f, target));
    });
  }

  /**
   * Поиск по всему хранилищу (UI.md): живые записи, у которых подстрока query входит в title, username, url
   * или один из тегов — без учёта регистра. Пароль и заметки не ищутся. Пустой/пробельный запрос — все
   * живые записи. Порядок — канонический, как entriesList. Сравнение то же, что VaultData.Search в C#.
   */
  search(query: string): VaultEntry[] {
    const needle = searchKey(query).trim();
    if (needle === '') return this.entriesList;
    return this.entriesList.filter(e =>
      searchKey(e.title).includes(needle) || searchKey(e.username).includes(needle)
      || searchKey(e.url).includes(needle) || e.tags.some(t => searchKey(t).includes(needle)));
  }

  /** Теги живых записей: по убыванию частоты, затем по тегу (ординально). */
  get tags(): { tag: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const e of this.entriesList) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || ordinal(a.tag, b.tag));
  }

  // --- папки ---
  /** Все папки, включая tombstones. */
  get allFolders(): VaultFolder[] { return sortEntries([...this.folders.values()]); }
  /** Живые папки (плоский список; дерево — folderTree). */
  get foldersList(): VaultFolder[] { return sortEntries([...this.folders.values()].filter(f => !f.deleted)); }

  findFolder(id: string): VaultFolder | undefined {
    const f = this.folders.get(id.toLowerCase());
    return f && !f.deleted ? f : undefined;
  }

  resolve(): ResolvedFolders { return resolveFolders([...this.folders.values()]); }

  addFolder(name: string, parentId = ''): VaultFolder {
    const validName = validateFolderName(name);
    const parent = String(parentId ?? '').toLowerCase();
    const r = this.resolve();
    this.requireFolderOrRoot(parent, r);
    if (parent !== '' && r.depths.get(parent)! >= MAX_FOLDER_DEPTH)
      throw new RangeError(`Folders can be nested at most ${MAX_FOLDER_DEPTH} levels deep.`);
    const t = this.now();
    const f: VaultFolder = { id: uuidV4(this.sodium), name: validName, parentId: parent, createdAt: t, updatedAt: t, deleted: false };
    this.folders.set(f.id, f);
    return f;
  }

  renameFolder(id: string, name: string): VaultFolder {
    const old = this.findFolder(id);
    if (!old) throw new Error(`Folder ${id} not found.`);
    const f = { ...old, name: validateFolderName(name), updatedAt: this.next(old.updatedAt) };
    this.folders.set(f.id, f);
    return f;
  }

  /** Перенести папку ('' — в корень). Нельзя в саму себя, в потомка и глубже MAX_FOLDER_DEPTH. */
  moveFolder(id: string, newParentId: string): VaultFolder {
    const old = this.findFolder(id);
    if (!old) throw new Error(`Folder ${id} not found.`);
    const parent = String(newParentId ?? '').toLowerCase();
    const r = this.resolve();
    this.requireFolderOrRoot(parent, r);
    if (parent !== '' && r.isSelfOrDescendant(parent, old.id))
      throw new RangeError('Cannot move a folder into itself or its descendant.');
    let maxDepth = 0;
    for (const [f, d] of r.depths) if (r.isSelfOrDescendant(f, old.id)) maxDepth = Math.max(maxDepth, d);
    const subtreeHeight = maxDepth - r.depths.get(old.id)! + 1;
    const parentDepth = parent === '' ? 0 : r.depths.get(parent)!;
    if (parentDepth + subtreeHeight > MAX_FOLDER_DEPTH)
      throw new RangeError(`Folders can be nested at most ${MAX_FOLDER_DEPTH} levels deep.`);
    const f = { ...old, parentId: parent, updatedAt: this.next(old.updatedAt) };
    this.folders.set(f.id, f);
    return f;
  }

  /** Tombstone: name очищается, parentId сохраняется; содержимое эффективно уходит к предку. */
  deleteFolder(id: string): void {
    const old = this.findFolder(id);
    if (!old) return;
    this.folders.set(old.id, { ...old, name: '', deleted: true, updatedAt: this.next(old.updatedAt) });
  }

  /** Эффективное дерево живых папок; дети — по имени без учёта регистра, затем по id. */
  get folderTree(): FolderNode[] {
    const r = this.resolve();
    const direct = new Map<string, number>();
    for (const e of this.entriesList) {
      const f = r.folderOf(e.folderId);
      if (f !== '') direct.set(f, (direct.get(f) ?? 0) + 1);
    }
    const children = new Map<string, VaultFolder[]>();
    for (const [id, p] of r.parents) {
      const list = children.get(p) ?? [];
      list.push(this.folders.get(id)!);
      children.set(p, list);
    }
    for (const list of children.values())
      list.sort((a, b) => ordinal(a.name.toLowerCase(), b.name.toLowerCase()) || ordinal(a.id, b.id));
    const build = (f: VaultFolder): FolderNode => {
      const kids = (children.get(f.id) ?? []).map(build);
      const own = direct.get(f.id) ?? 0;
      return { folder: f, depth: r.depths.get(f.id)!, children: kids, entryCount: own,
        totalEntryCount: own + kids.reduce((s, k) => s + k.totalEntryCount, 0) };
    };
    return (children.get('') ?? []).map(build);
  }

  /** Путь к эффективной папке от корня: для «Работа › Разработка». */
  pathOf(folderId: string): VaultFolder[] {
    return this.resolve().pathOf(folderId).map(id => this.folders.get(id)!);
  }

  private requireFolderOrRoot(folderId: string, r: ResolvedFolders = this.resolve()): void {
    if (folderId !== '' && !r.isLive(folderId)) throw new Error(`Folder ${folderId} not found.`);
  }

  private next(oldUpdatedAt: number): number { return Math.max(this.now(), oldUpdatedAt + 1); }

  delete(id: string): void {
    const old = this.entries.get(id.toLowerCase());
    if (!old || old.deleted) return;
    this.entries.set(old.id, normalizeEntry({ id: old.id, createdAt: old.createdAt, deleted: true,
      updatedAt: this.next(old.updatedAt) }));
  }

  save(): string {
    this.assertUnlocked();
    const s = this.sodium;
    const plain = s.from_string(JSON.stringify({ schema: 1, folders: this.allFolders, entries: this.allEntries }));
    try {
      const nonce = s.randombytes_buf(NONCE_BYTES);
      const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, s.from_string(header(this.envelope) + '/data'), null, nonce, this.vaultKey);
      this.envelope = { ...this.envelope, data: { nonce: Vault.b64(s, nonce), ct: Vault.b64(s, ct) } };
      return JSON.stringify(this.envelope, null, 2);
    } finally { s.memzero(plain); }
  }

  mergeFrom(remoteJson: string, password: string): void {
    this.assertUnlocked();
    this.mergeFromOpened(Vault.open(this.sodium, remoteJson, password, this.now));
  }

  /** Слияние с уже открытым удалённым хранилищем (открыто вне потока, напр. в воркере); `remote` блокируется. */
  mergeFromOpened(remote: Vault): void {
    try {
      this.assertUnlocked();
      if (!equalBytes(remote.vaultKey, this.vaultKey)) throw new Error('Remote file belongs to a different vault.');
      const merged = mergeEntries(this.allEntries, remote.allEntries);
      this.entries = new Map(merged.map(e => [e.id, e]));
      this.folders = new Map(mergeFolders(this.allFolders, remote.allFolders).map(f => [f.id, f]));
      if (!sameKey(remote.envelope, this.envelope)) this.previousEnvelopes.push(this.envelope);
      this.envelope = remote.envelope;
    } finally { remote.lock(); }
  }

  /**
   * Слить удалённую версию без пароля (SYNC.md). Если kdf+key удалённого файла совпадают с текущими
   * или с прежними заголовками этого хранилища (пароль сменили здесь и ещё не загрузили) — data
   * расшифровывается ключом из памяти, текущий заголовок сохраняется. Иначе ничего не меняет и
   * возвращает 'passwordChangedElsewhere'. VaultFormatError — файл не по формату или data повреждена.
   */
  tryMergeFrom(remoteJson: string): MergeOutcome {
    this.assertUnlocked();
    const remote = Vault.parse(this.sodium, remoteJson);
    if (!sameKey(remote, this.envelope) && !this.previousEnvelopes.some(p => sameKey(remote, p)))
      return 'passwordChangedElsewhere';
    const data = Vault.decryptData(this.sodium, remote, this.vaultKey);
    this.entries = new Map(mergeEntries(this.allEntries, [...data.entries.values()]).map(e => [e.id, e]));
    this.folders = new Map(mergeFolders(this.allFolders, [...data.folders.values()]).map(f => [f.id, f]));
    return 'merged';
  }

  changePassword(newPassword: string, kdf?: KdfParams): void {
    this.assertUnlocked();
    this.previousEnvelopes.push(this.envelope);
    this.envelope = Vault.wrapKey(this.sodium, this.vaultKey, newPassword, kdf ?? this.envelope.kdf);
  }

  lock(): void {
    this.sodium.memzero(this.vaultKey);
    this.vaultKey = new Uint8Array(0);
    this.entries = new Map();
    this.folders = new Map();
    this.previousEnvelopes = [];
  }

  private assertUnlocked() { if (this.isLocked) throw new Error('Vault is locked.'); }
}

/** Тот же заголовок KDF и тот же обёрнутый ключ (данные не секретные). */
function sameKey(a: VaultEnvelope, b: VaultEnvelope): boolean {
  return a.kdf.alg === b.kdf.alg && a.kdf.ops === b.kdf.ops && a.kdf.mem === b.kdf.mem && a.kdf.salt === b.kdf.salt
    && a.key.nonce === b.key.nonce && a.key.ct === b.key.ct;
}

function validateTags(tags: unknown): void {
  if (Array.isArray(tags) && tags.some(t => String(t ?? '').trim().length > MAX_TAG_LENGTH))
    throw new RangeError(`Tags must be at most ${MAX_TAG_LENGTH} characters.`);
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function uuidV4(s: Sodium): string {
  const b = s.randombytes_buf(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
