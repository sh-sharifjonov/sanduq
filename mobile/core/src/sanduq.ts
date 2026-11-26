/**
 * Sanduq — ядро формата v1 для JS/TS (Android на React Native).
 * Контракт: docs/VAULT_FORMAT.md. Должно быть побайтово совместимо с Sanduq.Core (C#).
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
  notes: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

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

function normalizeEntry(e: Partial<VaultEntry>): VaultEntry {
  return {
    id: String(e.id ?? '').toLowerCase(),
    title: e.title ?? '', username: e.username ?? '', password: e.password ?? '',
    url: e.url ?? '', notes: e.notes ?? '', tags: Array.isArray(e.tags) ? e.tags : [],
    createdAt: e.createdAt ?? 0, updatedAt: e.updatedAt ?? 0, deleted: e.deleted === true,
  };
}

/** Ординальное сравнение (UTF-16 code units) — как string.CompareOrdinal в C#. */
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const sortEntries = (list: VaultEntry[]) =>
  list.sort((a, b) => a.createdAt - b.createdAt || ordinal(a.id, b.id));

// ---------- слияние (раздел 5) ----------
const tieKey = (e: VaultEntry) => [e.title, e.username, e.password, e.url, e.notes].join('\u0000');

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

// ---------- хранилище ----------
export class Vault {
  private constructor(
    private readonly sodium: Sodium,
    private vaultKey: Uint8Array,
    private envelope: VaultEnvelope,
    private entries: Map<string, VaultEntry>,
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
    return e as VaultEnvelope;
  }

  // --- публичный API ---
  static create(s: Sodium, password: string, kdf: KdfParams = DEFAULT_KDF, now: () => number = Date.now): Vault {
    const vaultKey = s.randombytes_buf(KEY_BYTES);
    return new Vault(s, vaultKey, Vault.wrapKey(s, vaultKey, password, kdf), new Map(), now);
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

    const map = new Map<string, VaultEntry>();
    for (const raw of payload.entries ?? []) { const e = normalizeEntry(raw); map.set(e.id, e); }
    return new Vault(s, vaultKey, env, map, now);
  }

  get isLocked() { return this.vaultKey.length === 0; }

  /** Живые записи для UI. */
  get entriesList(): VaultEntry[] { return sortEntries([...this.entries.values()].filter(e => !e.deleted)); }
  /** Все записи, включая tombstones. */
  get allEntries(): VaultEntry[] { return sortEntries([...this.entries.values()]); }

  add(draft: Partial<Omit<VaultEntry, 'id' | 'createdAt' | 'updatedAt' | 'deleted'>>): VaultEntry {
    const t = this.now();
    const e = normalizeEntry({ ...draft, id: uuidV4(this.sodium), createdAt: t, updatedAt: t, deleted: false });
    this.entries.set(e.id, e);
    return e;
  }

  update(changed: VaultEntry): VaultEntry {
    const old = this.entries.get(changed.id.toLowerCase());
    if (!old || old.deleted) throw new Error(`Entry ${changed.id} not found.`);
    const e = normalizeEntry({ ...changed, id: old.id, createdAt: old.createdAt, deleted: false,
      updatedAt: Math.max(this.now(), old.updatedAt + 1) });
    this.entries.set(e.id, e);
    return e;
  }

  delete(id: string): void {
    const old = this.entries.get(id.toLowerCase());
    if (!old || old.deleted) return;
    this.entries.set(old.id, normalizeEntry({ id: old.id, createdAt: old.createdAt, deleted: true,
      updatedAt: Math.max(this.now(), old.updatedAt + 1) }));
  }

  save(): string {
    this.assertUnlocked();
    const s = this.sodium;
    const plain = s.from_string(JSON.stringify({ schema: 1, entries: this.allEntries }));
    try {
      const nonce = s.randombytes_buf(NONCE_BYTES);
      const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, s.from_string(header(this.envelope) + '/data'), null, nonce, this.vaultKey);
      this.envelope = { ...this.envelope, data: { nonce: Vault.b64(s, nonce), ct: Vault.b64(s, ct) } };
      return JSON.stringify(this.envelope, null, 2);
    } finally { s.memzero(plain); }
  }

  mergeFrom(remoteJson: string, password: string): void {
    this.assertUnlocked();
    const remote = Vault.open(this.sodium, remoteJson, password, this.now);
    try {
      if (!equalBytes(remote.vaultKey, this.vaultKey)) throw new Error('Remote file belongs to a different vault.');
      const merged = mergeEntries(this.allEntries, remote.allEntries);
      this.entries = new Map(merged.map(e => [e.id, e]));
      this.envelope = remote.envelope;
    } finally { remote.lock(); }
  }

  changePassword(newPassword: string, kdf?: KdfParams): void {
    this.assertUnlocked();
    this.envelope = Vault.wrapKey(this.sodium, this.vaultKey, newPassword, kdf ?? this.envelope.kdf);
  }

  lock(): void {
    this.sodium.memzero(this.vaultKey);
    this.vaultKey = new Uint8Array(0);
    this.entries = new Map();
  }

  private assertUnlocked() { if (this.isLocked) throw new Error('Vault is locked.'); }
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
