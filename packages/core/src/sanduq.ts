/**
 * Sanduq — ядро формата для всех клиентов: пишет v2–v4 (ADR 0008, 0012, 0013), читает и v1.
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

/** Ровно один id хранилища/ключа: 16 случайных байт в base64. */
export const ID_BYTES = 16;
/** Прежних ключей в keyring — не больше (старшие отбрасываются). */
export const MAX_KEYRING = 32;

interface KdfField { alg: 'argon2id13'; ops: number; mem: number; salt: string }
interface Box { nonce: string; ct: string }

/** Слот: vault key, обёрнутый KEK из пароля или кода восстановления (VAULT_FORMAT.md §3). */
export interface KeySlot extends Box { type: 'password' | 'recovery'; kdf: KdfField }
/** Прежний vault key, обёрнутый текущим. */
export interface KeyringItem extends Box { kid: string }

/** Последняя версия формата. v3 = v2 + резервные коды в нагрузке (ADR 0012), v4 = v3 + корзина (ADR 0013). */
export const FORMAT_VERSION = 4;

/** Конверт v2, v3 и v4 (ADR 0008, 0012, 0013): v3 пишется, только если есть резервные коды, v4 — только если корзина не пуста. */
export interface VaultEnvelope {
  format: 'sanduq';
  version: 2 | 3 | 4;
  vaultId: string;
  kid: string;
  slots: KeySlot[];
  keyring: KeyringItem[];
  data: Box;
}

/** Конверт v1: только чтение. */
interface VaultEnvelopeV1 { format: 'sanduq'; version: 1; kdf: KdfField; key: Box; data: Box }

/** Резервный код 2FA (ADR 0012): секрет, как password. */
export interface BackupCode { code: string; used: boolean }

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  /** Id папки или '' (корень). Как в файле — эффективная папка: resolveFolders(...).folderOf. */
  folderId: string;
  notes: string;
  /** `otpauth://totp/…` или '' (нет TOTP). Секрет, как password. Тегов в schema 2 нет (ADR 0008, решение 9). */
  totp: string;
  /** Резервные коды 2FA в порядке ввода; [] — нет. Есть хотя бы у одной записи — файл не ниже version 3. */
  backupCodes: BackupCode[];
  /** Иконка сайта: base64 PNG до 64×64 и 4 КБ или '' (ADR 0010). Восстановимый кэш, не правка пользователя. */
  icon: string;
  /** Unix-мс последней загрузки иконки (в том числе «иконки нет»), 0 — не загружалась. */
  iconFetchedAt: number;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  /** Запись в корзине с момента updatedAt (ADR 0013); поля целы. Не в корзине — поля нет ни в памяти, ни в файле. */
  trashed?: true;
}

/** Поля новой записи: остальное заполняет ядро. */
export type EntryDraft = Partial<Omit<VaultEntry, 'id' | 'icon' | 'iconFetchedAt' | 'createdAt' | 'updatedAt' | 'deleted' | 'trashed'>>;

/** Срок записи в корзине (ADR 0013): потом она становится обычным tombstone. */
export const TRASH_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;
const trashExpired = (e: VaultEntry, now: number) => e.trashed === true && now - e.updatedAt >= TRASH_DAYS * DAY_MS;

/** Дней до окончательного удаления записи из корзины: 1…30 (неполный день — целый; часы другого устройства могли спешить). */
export const trashDaysLeft = (e: VaultEntry, now: number = Date.now()): number =>
  Math.min(TRASH_DAYS, Math.max(1, Math.ceil(TRASH_DAYS - (now - e.updatedAt) / DAY_MS)));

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
/** В хранилище нет кода восстановления (или это файл v1). */
export class NoRecoveryCodeError extends Error {
  constructor() { super('This vault has no recovery code.'); }
}

// ---------- AAD (VAULT_FORMAT.md §3) ----------
const v1Header = (e: VaultEnvelopeV1) => `sanduq/1/${e.kdf.alg}/${e.kdf.ops}/${e.kdf.mem}/${e.kdf.salt}`;
type EnvelopeId = Pick<VaultEnvelope, 'vaultId' | 'kid'>;
const aadBase = (e: EnvelopeId) => `sanduq/2/${e.vaultId}/${e.kid}`;
const slotAad = (e: EnvelopeId, type: KeySlot['type'], k: KdfField) =>
  `${aadBase(e)}/slot/${type}/argon2id13/${k.ops}/${k.mem}/${k.salt}`;
const keyringAad = (e: EnvelopeId, kid: string) => `${aadBase(e)}/keyring/${kid}`;
/** AAD нагрузки покрывает весь конверт: слоты и keyring нельзя испортить, подменить или откатить незаметно. */
const dataAad = (e: Omit<VaultEnvelope, 'data'>) => aadBase(e) + '/data'
  + e.slots.map(s => `/${s.type}/${s.kdf.ops}/${s.kdf.mem}/${s.kdf.salt}/${s.nonce}/${s.ct}`).join('')
  + e.keyring.map(k => `/keyring/${k.kid}/${k.nonce}/${k.ct}`).join('');

/** Строгий разбор v2: объект ровно с этими полями, иначе «неподдерживаемый формат». */
function fields(o: unknown, keys: readonly string[], what: string): Record<string, unknown> {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new VaultFormatError(`Bad ${what}.`);
  const k = Object.keys(o);
  if (k.length !== keys.length || !keys.every(x => k.includes(x))) throw new VaultFormatError(`Unsupported fields in ${what}.`);
  return o as Record<string, unknown>;
}

function validKdf(k: KdfParams): boolean {
  return Number.isInteger(k.ops) && Number.isInteger(k.mem)
    && k.ops >= KDF_LIMITS.minOps && k.ops <= KDF_LIMITS.maxOps
    && k.mem >= KDF_LIMITS.minMem && k.mem <= KDF_LIMITS.maxMem;
}

// ---------- иконки сайтов (ADR 0010) ----------
export const MAX_ICON_BYTES = 4095; // кратно 3: ровно 5460 символов base64
export const MAX_ICON_SIDE = 64;
/** Внутренние имена: не сайты, наружу не отправляются. */
const PRIVATE_SUFFIX = /\.(local|localhost|localdomain|internal|intranet|private|lan|home|corp|arpa|test|invalid|example|onion)$/;

/**
 * Имя сайта записи, для которого загружается иконка, или '' (не https, IP, внутреннее имя, не адрес). Адрес без схемы — https.
 * Своим разбором, а не через URL: от результата зависит слияние, а URL в Hermes, браузере и Node ведёт себя по-разному.
 */
export function siteHost(url: string): string {
  const m = /^(?:https:\/\/(?:[^/?#@\\]*@)?)?([^/?#@:\\]+)(?::\d*)?(?:[/?#]|$)/i.exec(url.trim());
  const host = (m?.[1] ?? '').toLowerCase().replace(/\.$/, '');
  if (host.length > 253 || !/^[a-z\d_\-\u0080-\uffff]+(\.[a-z\d_\-\u0080-\uffff]+)+$/.test(host)) return '';
  return /\.\d[^.]*$/.test(host) || PRIVATE_SUFFIX.test(host) ? '' : host; // зона с цифры — это IP-адрес
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Байты иконки недоверенные (сайт, чужое устройство): только PNG со сторонами 1–64 и не больше 4 КБ. */
export function isSiteIcon(b64: unknown): b64 is string {
  if (typeof b64 !== 'string' || b64.length > MAX_ICON_BYTES / 3 * 4) return false;
  // Сигнатура PNG, длина и имя IHDR, два старших байта ширины — ровно 24 символа base64.
  if (!/^iVBORw0KGgoAAAANSUhEUgAA[A-Za-z\d+/]{8,}={0,2}$/.test(b64) || b64.length % 4 !== 0) return false;
  const n = (at: number) => [0, 1, 2, 3].reduce((v, i) => v * 64 + B64.indexOf(b64[at + i]!), 0);
  const width = n(24) >> 8, height = (n(24) & 255) * 2 ** 24 + n(28);
  return width >= 1 && width <= MAX_ICON_SIDE && height >= 1 && height <= MAX_ICON_SIDE;
}

/** Запись из файла или черновика: известные поля (теги v1 отбрасываются — ADR 0008, решение 9), строки не null. */
function normalizeEntry(e: Partial<VaultEntry>): VaultEntry {
  return {
    id: String(e.id ?? '').toLowerCase(),
    title: e.title ?? '', username: e.username ?? '', password: e.password ?? '',
    url: e.url ?? '', folderId: String(e.folderId ?? '').toLowerCase(), notes: e.notes ?? '',
    totp: typeof e.totp === 'string' ? e.totp : '',
    backupCodes: (Array.isArray(e.backupCodes) ? e.backupCodes : [])
      .filter(c => typeof c?.code === 'string' && c.code !== '').map(c => ({ code: c.code, used: c.used === true })),
    icon: isSiteIcon(e.icon) ? e.icon : '', iconFetchedAt: Number.isSafeInteger(e.iconFetchedAt) ? e.iconFetchedAt! : 0,
    createdAt: e.createdAt ?? 0, updatedAt: e.updatedAt ?? 0, deleted: e.deleted === true,
    ...(e.trashed === true && e.deleted !== true && { trashed: true as const }),
  };
}

/** Все поля очищены; updatedAt задаёт вызывающий: правка пользователя — next(), истёкшая корзина — прежний (ADR 0013). */
const tombstone = (e: VaultEntry, updatedAt: number): VaultEntry =>
  normalizeEntry({ id: e.id, createdAt: e.createdAt, updatedAt, deleted: true });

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
// schema 2: totp в ключе ничьей, иначе версии, различающиеся только totp, «равны» и каждое устройство оставит свою.
const tieKey = (e: VaultEntry) => [e.title, e.username, e.password, e.url, e.notes, e.folderId, e.totp,
  ...e.backupCodes.map(c => (c.used ? '1' : '0') + c.code)].join('\u0000');
const folderTieKey = (f: VaultFolder) => [f.name, f.parentId].join('\u0000');

/** При равном updatedAt: tombstone > в корзине > живая (ADR 0013). */
const rank = (e: VaultEntry) => (e.deleted ? 2 : e.trashed ? 1 : 0);

function pickVersion(a: VaultEntry, b: VaultEntry): VaultEntry {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (rank(a) !== rank(b)) return rank(a) > rank(b) ? a : b;
  return ordinal(tieKey(a), tieKey(b)) >= 0 ? a : b;
}

/** Побеждает версия записи; иконка выбирается отдельно (§5.1): самая свежая из версий с тем же сайтом. */
export function pick(a: VaultEntry, b: VaultEntry): VaultEntry {
  const winner = pickVersion(a, b), other = winner === a ? b : a;
  const newer = other.iconFetchedAt - winner.iconFetchedAt || ordinal(other.icon, winner.icon);
  if (winner.deleted || newer <= 0 || siteHost(other.url) !== siteHost(winner.url)) return winner;
  return { ...winner, icon: other.icon, iconFetchedAt: other.iconFetchedAt };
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
export function uniformInt(s: Sodium, n: number): number {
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
type Payload = { entries: Map<string, VaultEntry>; folders: Map<string, VaultFolder> };
type RingKey = { kid: string; key: Uint8Array };

export class Vault {
  private constructor(
    private readonly sodium: Sodium,
    private vaultKey: Uint8Array,
    private envelope: VaultEnvelope,
    /** Прежние ключи (расшифрованный keyring), новые первыми. */
    private keyring: RingKey[],
    private entries: Map<string, VaultEntry>,
    private folders: Map<string, VaultFolder>,
    private readonly now: () => number,
  ) {}

  // --- криптография ---
  private static b64 = (s: Sodium, b: Uint8Array) => s.to_base64(b, s.base64_variants.ORIGINAL);
  private static unb64(s: Sodium, str: unknown, expectedLen?: number): Uint8Array {
    let out: Uint8Array;
    try { out = s.from_base64(String(str ?? ''), s.base64_variants.ORIGINAL); }
    catch { throw new VaultFormatError('Invalid base64.'); }
    if (expectedLen !== undefined && out.length !== expectedLen) throw new VaultFormatError('Bad field length.');
    return out;
  }
  private static newId = (s: Sodium) => Vault.b64(s, s.randombytes_buf(ID_BYTES));

  private static deriveKek(s: Sodium, secret: string, salt: Uint8Array, kdf: KdfParams): Uint8Array {
    const pwd = s.from_string(secret.normalize('NFC'));
    try { return s.crypto_pwhash(KEY_BYTES, pwd, salt, kdf.ops, kdf.mem, s.crypto_pwhash_ALG_ARGON2ID13); }
    finally { s.memzero(pwd); }
  }

  private static seal(s: Sodium, plain: Uint8Array, aad: string, key: Uint8Array): Box {
    const nonce = s.randombytes_buf(NONCE_BYTES);
    const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, s.from_string(aad), null, nonce, key);
    return { nonce: Vault.b64(s, nonce), ct: Vault.b64(s, ct) };
  }

  /** null — AEAD не сошёлся: не тот ключ или порча. */
  private static unseal(s: Sodium, box: Box, aad: string, key: Uint8Array): Uint8Array | null {
    try {
      return s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, Vault.unb64(s, box.ct), s.from_string(aad), Vault.unb64(s, box.nonce), key);
    } catch (e) {
      if (e instanceof VaultFormatError) throw e;
      return null;
    }
  }

  private static wrapSlot(s: Sodium, key: Uint8Array, secret: string, type: KeySlot['type'], kdf: KdfParams, id: EnvelopeId): KeySlot {
    if (!validKdf(kdf)) throw new VaultFormatError('KDF parameters out of range.');
    const salt = s.randombytes_buf(SALT_BYTES);
    const k: KdfField = { alg: 'argon2id13', ops: kdf.ops, mem: kdf.mem, salt: Vault.b64(s, salt) };
    const kek = Vault.deriveKek(s, secret, salt, kdf);
    try { return { type, kdf: k, ...Vault.seal(s, key, slotAad(id, type, k), kek) }; }
    finally { s.memzero(kek); }
  }

  private static unwrapSlot(s: Sodium, env: EnvelopeId, slot: KeySlot, secret: string): Uint8Array {
    const kek = Vault.deriveKek(s, secret, Vault.unb64(s, slot.kdf.salt), slot.kdf);
    try {
      const key = Vault.unseal(s, slot, slotAad(env, slot.type, slot.kdf), kek);
      if (!key || key.length !== KEY_BYTES) throw new WrongPasswordError();
      return key;
    } finally { s.memzero(kek); }
  }

  /** Конверт v2 под ключом key: слот пароля, необязательный слот кода, keyring из прежних ключей. data — при save(). */
  private static envelopeFor(s: Sodium, id: EnvelopeId, key: Uint8Array, password: string, kdf: KdfParams,
    recoveryCode: string | null, ring: RingKey[]): VaultEnvelope {
    const code = recoveryCode === null ? null : normalizeRecoveryCode(recoveryCode); // ошибка формата — до Argon2
    const slots = [Vault.wrapSlot(s, key, password, 'password', kdf, id)];
    if (code !== null) slots.push(Vault.wrapSlot(s, key, code, 'recovery', kdf, id));
    const keyring = ring.map(k => ({ kid: k.kid, ...Vault.seal(s, k.key, keyringAad(id, k.kid), key) }));
    return { format: 'sanduq', version: 2, vaultId: id.vaultId, kid: id.kid, slots, keyring, data: { nonce: '', ct: '' } };
  }

  // --- разбор ---
  private static parse(s: Sodium, json: string): { v: 1; env: VaultEnvelopeV1 } | { v: 2; env: VaultEnvelope } {
    let e: any;
    try { e = JSON.parse(json); } catch { throw new VaultFormatError('Invalid JSON.'); }
    if (e?.format !== 'sanduq') throw new VaultFormatError('Not a sanduq file.');
    if (e.version === 2 || e.version === 3 || e.version === 4) return { v: 2, env: Vault.parseV2(s, e, e.version) };
    if (e.version === 1) return { v: 1, env: Vault.parseV1(s, e) };
    throw new VaultFormatError(`Unsupported version ${e.version}.`);
  }

  private static parseV1(s: Sodium, e: any): VaultEnvelopeV1 {
    if (e.kdf?.alg !== 'argon2id13') throw new VaultFormatError('Unsupported KDF.');
    if (!validKdf({ ops: e.kdf.ops, mem: e.kdf.mem })) throw new VaultFormatError('KDF parameters out of range.');
    Vault.unb64(s, e.kdf.salt, SALT_BYTES);
    Vault.unb64(s, e.key?.nonce, NONCE_BYTES);
    Vault.unb64(s, e.key?.ct, KEY_BYTES + TAG_BYTES);
    Vault.unb64(s, e.data?.nonce, NONCE_BYTES);
    if (Vault.unb64(s, e.data?.ct).length < TAG_BYTES) throw new VaultFormatError('Bad data ciphertext.');
    // Только проверенные поля: прочие поля конверта не защищены AEAD.
    return {
      format: 'sanduq', version: 1,
      kdf: { alg: 'argon2id13', ops: e.kdf.ops, mem: e.kdf.mem, salt: String(e.kdf.salt) },
      key: { nonce: String(e.key.nonce), ct: String(e.key.ct) },
      data: { nonce: String(e.data.nonce), ct: String(e.data.ct) },
    };
  }

  /** ADR 0008 §6: конверт строится только из известных полей; неизвестное поле, слот или лишний ключ — отказ. */
  private static parseV2(s: Sodium, root: unknown, version: VaultEnvelope['version']): VaultEnvelope {
    const str = (v: unknown, len?: number): string => {
      if (typeof v !== 'string') throw new VaultFormatError('Bad field type.');
      Vault.unb64(s, v, len);
      return v;
    };
    const kdf = (raw: unknown): KdfField => {
      const k = fields(raw, ['alg', 'ops', 'mem', 'salt'], 'kdf');
      if (k.alg !== 'argon2id13') throw new VaultFormatError('Unsupported KDF.');
      if (!validKdf({ ops: k.ops as number, mem: k.mem as number })) throw new VaultFormatError('KDF parameters out of range.');
      return { alg: 'argon2id13', ops: k.ops as number, mem: k.mem as number, salt: str(k.salt, SALT_BYTES) };
    };
    const r = fields(root, ['format', 'version', 'vaultId', 'kid', 'slots', 'keyring', 'data'], 'envelope');
    const vaultId = str(r.vaultId, ID_BYTES), kid = str(r.kid, ID_BYTES);
    if (!Array.isArray(r.slots) || r.slots.length < 1 || r.slots.length > 2) throw new VaultFormatError('Bad slots.');
    const slots = r.slots.map((raw: unknown, i: number): KeySlot => {
      const sl = fields(raw, ['type', 'kdf', 'nonce', 'ct'], 'slot');
      if (sl.type !== (i === 0 ? 'password' : 'recovery')) throw new VaultFormatError('Unsupported slot.');
      return { type: sl.type as KeySlot['type'], kdf: kdf(sl.kdf), nonce: str(sl.nonce, NONCE_BYTES), ct: str(sl.ct, KEY_BYTES + TAG_BYTES) };
    });
    if (!Array.isArray(r.keyring) || r.keyring.length > MAX_KEYRING) throw new VaultFormatError('Bad keyring.');
    const seen = new Set([kid]);
    const keyring = r.keyring.map((raw: unknown): KeyringItem => {
      const k = fields(raw, ['kid', 'nonce', 'ct'], 'keyring item');
      const id = str(k.kid, ID_BYTES);
      if (seen.has(id)) throw new VaultFormatError('Duplicate key id in keyring.');
      seen.add(id);
      return { kid: id, nonce: str(k.nonce, NONCE_BYTES), ct: str(k.ct, KEY_BYTES + TAG_BYTES) };
    });
    const d = fields(r.data, ['nonce', 'ct'], 'data');
    const data = { nonce: str(d.nonce, NONCE_BYTES), ct: str(d.ct) };
    if (Vault.unb64(s, data.ct).length < TAG_BYTES) throw new VaultFormatError('Bad data ciphertext.');
    return { format: 'sanduq', version, vaultId, kid, slots, keyring, data };
  }

  /** Нагрузка: null — AEAD не сошёлся; schema должна совпадать с version конверта: она под AEAD и не даёт подменить version. */
  private static tryPayload(s: Sodium, box: Box, aad: string, key: Uint8Array, schema: 1 | 2 | 3 | 4): Payload | null {
    const plain = Vault.unseal(s, box, aad, key);
    if (!plain) return null;
    let payload: any;
    try { payload = JSON.parse(s.to_string(plain)); }
    catch { throw new VaultFormatError('Invalid payload.'); }
    finally { s.memzero(plain); }
    if (payload?.schema !== schema) throw new VaultFormatError(`Unsupported schema ${payload?.schema}.`);
    const entries = new Map<string, VaultEntry>();
    for (const raw of payload.entries ?? []) { const e = normalizeEntry(raw); entries.set(e.id, e); }
    const folders = new Map<string, VaultFolder>();
    for (const raw of payload.folders ?? []) { const f = normalizeFolder(raw); folders.set(f.id, f); }
    return { entries, folders };
  }

  private static payload(s: Sodium, box: Box, aad: string, key: Uint8Array, schema: 1 | 2 | 3 | 4): Payload {
    const p = Vault.tryPayload(s, box, aad, key, schema);
    if (!p) throw new VaultFormatError('Vault data is corrupted or was tampered with.');
    return p;
  }

  private static unsealKeyring(s: Sodium, env: VaultEnvelope, key: Uint8Array): RingKey[] {
    const ring: RingKey[] = [];
    for (const k of env.keyring) {
      const old = Vault.unseal(s, k, keyringAad(env, k.kid), key);
      if (!old || old.length !== KEY_BYTES) {
        for (const r of ring) s.memzero(r.key);
        throw new VaultFormatError('Vault keyring is corrupted or was tampered with.');
      }
      ring.push({ kid: k.kid, key: old });
    }
    return ring;
  }

  /** Открыть v2 известным ключом; ключ переходит во владение Vault (при ошибке затирается). */
  private static fromKey(s: Sodium, env: VaultEnvelope, key: Uint8Array, now: () => number): Vault {
    try {
      const { entries, folders } = Vault.payload(s, env.data, dataAad(env), key, env.version); // проверяет и слоты, и keyring
      return new Vault(s, key, env, Vault.unsealKeyring(s, env, key), entries, folders, now);
    } catch (e) { s.memzero(key); throw e; }
  }

  // --- публичный API ---
  /** recoveryCode — сразу слот кода восстановления (generateRecoveryCode), null — без него (можно добавить ротацией). */
  static create(s: Sodium, password: string, kdf: KdfParams = DEFAULT_KDF, now: () => number = Date.now,
    recoveryCode: string | null = null): Vault {
    const key = s.randombytes_buf(KEY_BYTES);
    let env: VaultEnvelope;
    try { env = Vault.envelopeFor(s, { vaultId: Vault.newId(s), kid: Vault.newId(s) }, key, password, kdf, recoveryCode, []); }
    catch (e) { s.memzero(key); throw e; }
    return new Vault(s, key, env, [], new Map(), new Map(), now);
  }

  static open(s: Sodium, json: string, password: string, now: () => number = Date.now): Vault {
    const p = Vault.parse(s, json);
    if (p.v === 2) return Vault.fromKey(s, p.env, Vault.unwrapSlot(s, p.env, p.env.slots[0]!, password), now);
    return Vault.openV1(s, p.env, password, now);
  }

  /**
   * ADR 0008 §5: v1 читается, в памяти сразу v2 — новые vaultId и kid, тот же ключ и пароль (новый salt),
   * keyring пуст. Первое save() пишет v2. Ротация не нужна: набор секретов не изменился.
   */
  private static openV1(s: Sodium, env: VaultEnvelopeV1, password: string, now: () => number): Vault {
    const kek = Vault.deriveKek(s, password, Vault.unb64(s, env.kdf.salt), env.kdf);
    let key: Uint8Array | null;
    try { key = Vault.unseal(s, env.key, v1Header(env) + '/key', kek); }
    finally { s.memzero(kek); }
    if (!key) throw new WrongPasswordError();
    try {
      const { entries, folders } = Vault.payload(s, env.data, v1Header(env) + '/data', key, 1);
      const v2 = Vault.envelopeFor(s, { vaultId: Vault.newId(s), kid: Vault.newId(s) }, key, password, env.kdf, null, []);
      return new Vault(s, key, v2, [], entries, folders, now);
    } catch (e) { s.memzero(key); throw e; }
  }

  /** «Забыли пароль?» (ADR 0008 §2): открыть кодом восстановления. Дальше — обязательная rotate с новым паролем. */
  static openWithRecoveryCode(s: Sodium, json: string, recoveryCode: string, now: () => number = Date.now): Vault {
    const p = Vault.parse(s, json);
    const code = normalizeRecoveryCode(recoveryCode);
    if (p.v !== 2 || p.env.slots.length < 2) throw new NoRecoveryCodeError();
    return Vault.fromKey(s, p.env, Vault.unwrapSlot(s, p.env, p.env.slots[1]!, code), now);
  }

  /**
   * Открыть уже полученным vault key (биометрия, ключ из воркера; SECURITY.md §4): пароль и KDF не нужны.
   * Только v2: файлу v1 один раз нужен пароль (иначе ядру пришлось бы писать v1). Ключ копируется; неверный ключ
   * или ключ после ротации → VaultFormatError. Копию ключа на устройстве храните вместе с keyId (ADR 0008 §3).
   */
  static openWithKey(s: Sodium, json: string, key: Uint8Array, now: () => number = Date.now): Vault {
    if (key.length !== KEY_BYTES) throw new VaultFormatError('Invalid vault key length.');
    const p = Vault.parse(s, json);
    if (p.v !== 2) throw new VaultFormatError('A format v1 vault opens with the password once.');
    return Vault.fromKey(s, p.env, new Uint8Array(key), now);
  }

  /**
   * Открыть прежнюю версию этого же хранилища (ревизию Drive) отдельным объектом, ничего не сливая: ключом этого
   * хранилища — текущим или из keyring, как tryMergeFrom. null — ключ неизвестен или файл v1: нужен пароль той версии
   * (Vault.open). Объект держит копию ключа: закончив просмотр, вызовите lock().
   */
  openVersion(json: string): Vault | null {
    this.assertUnlocked();
    const s = this.sodium;
    const p = Vault.parse(s, json);
    if (p.v !== 2) return null;
    const env = p.env;
    const keys: RingKey[] = [{ kid: this.envelope.kid, key: this.vaultKey }, ...this.keyring];
    const known = keys.find(k => k.kid === env.kid)
      ?? keys.find(k => Vault.tryPayload(s, env.data, dataAad(env), k.key, env.version) !== null);
    return known ? Vault.fromKey(s, env, new Uint8Array(known.key), this.now) : null;
  }

  /** Копия vault key для защищённого хранилища ОС. Вызывающий обязан затереть её (`memzero`) после использования. */
  exportVaultKey(): Uint8Array {
    this.assertUnlocked();
    return new Uint8Array(this.vaultKey);
  }

  /** Id текущего vault key: копию ключа на устройстве хранить как {keyId, key} и сверять с файлом (ADR 0008 §3). */
  get keyId(): string { return this.envelope.kid; }
  /** Постоянный id хранилища (не секрет, подсказка UI «пароль сменили» vs «другое хранилище»). */
  get vaultId(): string { return this.envelope.vaultId; }
  get hasRecoveryCode(): boolean { return this.envelope.slots.length === 2; }

  get isLocked() { return this.vaultKey.length === 0; }

  /** Живые записи для UI: без корзины и tombstones. Поиск, папки, иконки, экспорт и расширение берут записи отсюда. */
  get entriesList(): VaultEntry[] { return sortEntries([...this.entries.values()].filter(e => !e.deleted && !e.trashed)); }
  /** Все записи, включая корзину и tombstones. */
  get allEntries(): VaultEntry[] { return sortEntries([...this.entries.values()]); }
  /** Корзина (ADR 0013): недавно удалённые первыми, без записей с истёкшим сроком. */
  get trashList(): VaultEntry[] {
    const now = this.now();
    return this.allEntries.filter(e => e.trashed && !trashExpired(e, now)).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Живая запись; в корзине или удалена — undefined. */
  find(id: string): VaultEntry | undefined {
    const e = this.entries.get(id.toLowerCase());
    return e && !e.deleted && !e.trashed ? e : undefined;
  }

  add(draft: EntryDraft): VaultEntry {
    const t = this.now();
    const e = normalizeEntry({ ...draft, icon: '', iconFetchedAt: 0, id: uuidV4(this.sodium), createdAt: t, updatedAt: t, deleted: false });
    this.requireFolderOrRoot(e.folderId);
    this.entries.set(e.id, e);
    return e;
  }

  update(changed: VaultEntry): VaultEntry {
    const old = this.find(changed.id);
    if (!old) throw new Error(`Entry ${changed.id} not found.`);
    // Иконка — от сайта, а не из формы: форма могла открыться до её загрузки.
    const { icon, iconFetchedAt } = siteHost(changed.url) === siteHost(old.url) ? old : { icon: '', iconFetchedAt: 0 };
    const e = normalizeEntry({ ...changed, icon, iconFetchedAt, id: old.id, createdAt: old.createdAt, deleted: false, trashed: undefined,
      updatedAt: this.next(old.updatedAt) });
    // Висячую ссылку, пришедшую с синхронизацией, не трогаем; новую — не допускаем.
    if (e.folderId !== old.folderId) this.requireFolderOrRoot(e.folderId);
    this.entries.set(e.id, e);
    return e;
  }

  /** Что с записью сейчас. Единственное место, где возврат из прежней версии это решает: всё, чего не отдаёт find(), — не живое. */
  entryState(id: string): 'live' | 'deleted' | 'absent' {
    return this.find(id) ? 'live' : this.entries.has(id.toLowerCase()) ? 'deleted' : 'absent';
  }

  /**
   * Вернуть удалённую (или пропавшую) запись из прежней версии файла под прежним id. Это обычная новая правка:
   * updatedAt новее tombstone, поэтому на других устройствах она побеждает по правилам §5.1 без их изменения.
   */
  restoreEntry(old: VaultEntry, folderId: string): VaultEntry {
    if (this.entryState(old.id) === 'live') throw new Error(`Entry ${old.id} is not deleted.`);
    if (old.deleted) throw new Error(`Entry ${old.id} has nothing to restore.`);
    const cur = this.entries.get(old.id.toLowerCase());
    const e = normalizeEntry({ ...old, folderId, createdAt: cur?.createdAt ?? old.createdAt, deleted: false,
      updatedAt: this.next(Math.max(cur?.updatedAt ?? 0, old.updatedAt)) });
    this.requireFolderOrRoot(e.folderId);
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

  /** Сайты живых записей, чьи иконки не загружались или загружены раньше `maxAgeMs` назад; без повторов. */
  iconHosts(maxAgeMs: number): string[] {
    const since = this.now() - maxAgeMs;
    return [...new Set(this.entriesList.filter(e => e.iconFetchedAt < since).map(e => siteHost(e.url)))].filter(h => h !== '');
  }

  /**
   * Записать иконку всем живым записям сайта; null — иконки у сайта нет (прежняя остаётся). Непригодная картинка = null.
   * `updatedAt` не меняется: загрузка иконки не должна перебить правку на другом устройстве.
   */
  setIcon(host: string, png: Uint8Array | null): void {
    const icon = png === null ? '' : Vault.b64(this.sodium, png);
    for (const e of this.entriesList) {
      if (host === '' || siteHost(e.url) !== host) continue;
      this.entries.set(e.id, { ...e, icon: isSiteIcon(icon) ? icon : e.icon, iconFetchedAt: this.next(e.iconFetchedAt) });
    }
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
   * Поиск по всему хранилищу (UI.md): живые записи, у которых подстрока query входит в title, username или url —
   * без учёта регистра. Пароль, заметки и теги не ищутся (теги удаляются из продукта, ADR 0008 решение 9).
   * Пустой/пробельный запрос — все живые записи. Порядок — канонический, как entriesList.
   */
  search(query: string): VaultEntry[] {
    const needle = searchKey(query).trim();
    if (needle === '') return this.entriesList;
    return this.entriesList.filter(e =>
      searchKey(e.title).includes(needle) || searchKey(e.username).includes(needle) || searchKey(e.url).includes(needle));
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

  /** В корзину на TRASH_DAYS дней: поля остаются. Пока корзина не пуста, файл — v4, старые клиенты его не откроют. */
  trash(id: string): void {
    const old = this.find(id);
    if (old) this.entries.set(old.id, { ...old, trashed: true, updatedAt: this.next(old.updatedAt) });
  }

  /** Вернуть из корзины; undefined — записи там уже нет. Папку удалили — запись окажется у её живого предка (§4.1). */
  restore(id: string): VaultEntry | undefined {
    const old = this.entries.get(id.toLowerCase());
    if (!old?.trashed) return undefined;
    const e = normalizeEntry({ ...old, trashed: undefined, updatedAt: this.next(old.updatedAt) });
    this.entries.set(e.id, e);
    return e;
  }

  /** Удалить навсегда (живую или из корзины): tombstone, поля стираются. */
  delete(id: string): void {
    const old = this.entries.get(id.toLowerCase());
    if (old && !old.deleted) this.entries.set(old.id, tombstone(old, this.next(old.updatedAt)));
  }

  emptyTrash(): void {
    for (const e of this.allEntries) if (e.trashed) this.delete(e.id);
  }

  /**
   * Записи с истёкшим сроком → tombstone; true — что-то изменилось, хранилище нужно сохранить. updatedAt прежний:
   * результат одинаков на всех устройствах, а любое действие пользователя позже удаления (вернул, изменил) новее и побеждает.
   */
  expireTrash(): boolean {
    const now = this.now();
    const expired = this.allEntries.filter(e => trashExpired(e, now));
    for (const e of expired) this.entries.set(e.id, tombstone(e, e.updatedAt));
    return expired.length > 0;
  }

  save(): string {
    this.assertUnlocked();
    const s = this.sodium;
    const entries = this.allEntries;
    // ADR 0012, 0013: прежний клиент потерял бы коды при перезаписи, а записи из корзины показал бы живыми — новую версию он
    // не откроет и не перезапишет. Нет ни кодов, ни корзины — файл прежний.
    const version = entries.some(e => e.trashed) ? 4 : entries.some(e => e.backupCodes.length > 0) ? 3 : 2;
    const plain = s.from_string(JSON.stringify({ schema: version, folders: this.allFolders, entries }));
    try {
      this.envelope = { ...this.envelope, version, data: Vault.seal(s, plain, dataAad(this.envelope), this.vaultKey) };
      return JSON.stringify(this.envelope, null, 2);
    } finally { s.memzero(plain); }
  }

  /**
   * Ротация (ADR 0008 §1) при любом изменении слотов: смена пароля или KDF, новый или удалённый код,
   * восстановление по коду. Новый vault key и kid; прежние ключи — в keyring (новые первыми, до 32).
   * recoveryCode — код для слота recovery: прежний (проверьте checkRecoveryCode) или новый (generateRecoveryCode);
   * null — без слота. Пароль и код подтверждает UI до вызова.
   */
  rotate(password: string, recoveryCode: string | null, kdf?: KdfParams): void {
    this.assertUnlocked();
    const s = this.sodium;
    const all = [{ kid: this.envelope.kid, key: this.vaultKey }, ...this.keyring];
    const ring = all.slice(0, MAX_KEYRING);
    const key = s.randombytes_buf(KEY_BYTES);
    let env: VaultEnvelope;
    try {
      env = Vault.envelopeFor(s, { vaultId: this.envelope.vaultId, kid: Vault.newId(s) }, key, password,
        kdf ?? this.envelope.slots[0]!.kdf, recoveryCode, ring);
    } catch (e) { s.memzero(key); throw e; }
    for (const dropped of all.slice(MAX_KEYRING)) s.memzero(dropped.key);
    this.envelope = env;
    this.vaultKey = key;
    this.keyring = ring;
  }

  /** Код открывает текущий слот recovery (перед ротацией «введите код восстановления»). */
  checkRecoveryCode(recoveryCode: string): boolean {
    this.assertUnlocked();
    const slot = this.envelope.slots[1];
    if (!slot) return false;
    let code: string;
    try { code = normalizeRecoveryCode(recoveryCode); } catch { return false; }
    let key: Uint8Array;
    try { key = Vault.unwrapSlot(this.sodium, this.envelope, slot, code); }
    catch (e) { if (e instanceof WrongPasswordError) return false; throw e; }
    try { return equalBytes(key, this.vaultKey); } finally { this.sodium.memzero(key); }
  }

  mergeFrom(remoteJson: string, password: string): void {
    this.assertUnlocked();
    this.mergeFromOpened(Vault.open(this.sodium, remoteJson, password, this.now));
  }

  /**
   * Слияние с уже открытым удалённым хранилищем (открыто вне потока, напр. в воркере); `remote` блокируется.
   * Тот же ключ — слить, свой конверт остаётся. Родословная (ADR 0008 §1): в keyring удалённого есть наш ключ
   * (по байтам, за постоянное время; kid не сверяется — после одновременного перехода v1 → v2 тот же ключ живёт под
   * разными kid) — это ротация нашего хранилища: слить и принять удалённый конверт. Иначе — чужое хранилище:
   * Error, ничего не изменено (DifferentVault).
   */
  mergeFromOpened(remote: Vault): void {
    try {
      this.assertUnlocked();
      const sameKey = equalBytes(remote.vaultKey, this.vaultKey);
      // Знать ключ = знать хранилище: проверка по kid лишь отвергала бы законную ротацию после одновременной миграции.
      let rotated = false;
      if (!sameKey) for (const k of remote.keyring) rotated = equalBytes(k.key, this.vaultKey) || rotated;
      if (!sameKey && !rotated) throw new Error('Remote file belongs to a different vault.');
      this.mergeData(remote.entries, remote.folders);
      if (rotated) {
        this.wipeKeys();
        this.vaultKey = new Uint8Array(remote.vaultKey);
        this.keyring = remote.keyring.map(k => ({ kid: k.kid, key: new Uint8Array(k.key) }));
        this.envelope = remote.envelope;
      }
    } finally { remote.lock(); }
  }

  /**
   * Слить удалённую версию без пароля (SYNC.md, ADR 0008 §1). Удалённый kid — текущий или из keyring: расшифровать
   * этим ключом, свой конверт остаётся (удалённый файл старше). Неизвестный kid или файл v1: пробуем текущий ключ и
   * ключи keyring. Тот же ключ под другим kid (два устройства одновременно перешли с v1) — сходимся на ординально
   * большем kid. Иначе ничего не меняет: 'passwordChangedElsewhere'. VaultFormatError — файл не по формату или порча.
   */
  tryMergeFrom(remoteJson: string): MergeOutcome {
    this.assertUnlocked();
    const s = this.sodium;
    const p = Vault.parse(s, remoteJson);
    const keys: RingKey[] = [{ kid: this.envelope.kid, key: this.vaultKey }, ...this.keyring];
    if (p.v === 1) {
      for (const k of keys) {
        const data = Vault.tryPayload(s, p.env.data, v1Header(p.env) + '/data', k.key, 1);
        if (data) { this.mergeData(data.entries, data.folders); return 'merged'; }
      }
      return 'passwordChangedElsewhere';
    }
    const env = p.env;
    const known = keys.find(k => k.kid === env.kid);
    if (known) {
      const data = Vault.payload(s, env.data, dataAad(env), known.key, env.version);
      this.mergeData(data.entries, data.folders);
      return 'merged';
    }
    for (const k of keys) {
      const data = Vault.tryPayload(s, env.data, dataAad(env), k.key, env.version);
      if (!data) continue;
      const adopt = k.key === this.vaultKey && ordinal(env.kid, this.envelope.kid) > 0;
      const ring = adopt ? Vault.unsealKeyring(s, env, this.vaultKey) : null;
      this.mergeData(data.entries, data.folders);
      if (ring) {
        for (const r of this.keyring) s.memzero(r.key);
        this.keyring = ring;
        this.envelope = env;
      }
      return 'merged';
    }
    return 'passwordChangedElsewhere';
  }

  /**
   * В двух файлах записано одно и то же: отличаются только nonce и шифротекст нагрузки (они случайны при каждом save()).
   * Сравниваются весь конверт (версия, kid, слоты, keyring) и вся расшифрованная нагрузка побайтно, без списка полей:
   * новое поле формата учитывается само. false — и при любом сомнении: файл v1, другой ключ, другой порядок полей.
   * VaultFormatError — один из файлов не по формату.
   */
  sameContent(jsonA: string, jsonB: string): boolean {
    this.assertUnlocked();
    const s = this.sodium;
    const a = Vault.parse(s, jsonA), b = Vault.parse(s, jsonB);
    if (a.v !== 2 || b.v !== 2) return false;
    const header = (env: VaultEnvelope) => JSON.stringify({ ...env, data: null });
    if (header(a.env) !== header(b.env)) return false;
    const x = Vault.unseal(s, a.env.data, dataAad(a.env), this.vaultKey);
    const y = Vault.unseal(s, b.env.data, dataAad(b.env), this.vaultKey);
    try { return x !== null && y !== null && equalBytes(x, y); }
    finally { if (x) s.memzero(x); if (y) s.memzero(y); }
  }

  lock(): void {
    this.wipeKeys();
    this.vaultKey = new Uint8Array(0);
    this.keyring = [];
    this.entries = new Map();
    this.folders = new Map();
  }

  private wipeKeys(): void {
    this.sodium.memzero(this.vaultKey);
    for (const k of this.keyring) this.sodium.memzero(k.key);
  }

  private mergeData(entries: Map<string, VaultEntry>, folders: Map<string, VaultFolder>): void {
    this.entries = new Map(mergeEntries(this.allEntries, [...entries.values()]).map(e => [e.id, e]));
    this.folders = new Map(mergeFolders(this.allFolders, [...folders.values()]).map(f => [f.id, f]));
    this.expireTrash(); // иначе истёкшее из чужого файла ушло бы в Drive и потребовало бы ещё одной записи
  }

  private assertUnlocked() { if (this.isLocked) throw new Error('Vault is locked.'); }
}

// ---------- код восстановления (ADR 0008 §2) ----------
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_CODE_LENGTH = 25;

/** Новый код: 125 бит CSPRNG → 25 символов Crockford base32, группы по 5 через «-». Не хранится и не логируется. */
export function generateRecoveryCode(s: Sodium): string {
  const b = s.randombytes_buf(16);
  let out = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const bit = i * 5 + j;
      v = (v << 1) | ((b[bit >> 3]! >> (7 - (bit & 7))) & 1);
    }
    out += CROCKFORD[v];
  }
  s.memzero(b);
  return out.match(/.{5}/g)!.join('-');
}

/** Ввод → 25 символов алфавита: верхний регистр, без пробелов и «-», O→0, I/L→1. Иначе RangeError — до Argon2. */
export function normalizeRecoveryCode(input: string): string {
  const c = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{25}$/.test(c)) throw new RangeError('Invalid recovery code format.');
  return c;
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
