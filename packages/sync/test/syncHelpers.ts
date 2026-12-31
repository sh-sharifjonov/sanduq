// Фейки для тестов синка: Drive в памяти (RemoteVaultStorage и fetch-уровень), локальная копия, «устройство».
import _sodium from 'libsodium-wrappers-sumo';
import { Vault, type KdfParams, type Sodium } from '../../core/src/sanduq';
import { SyncEngine } from '../src/SyncEngine';
import { FOLDER_MIME, FOLDER_QUERY, LIST_QUERY } from '../src/GoogleDriveRemote';
import {
  EMPTY_SYNC_STATE,
  RemoteStorageError, type LocalVaultStorage, type RemoteFileInfo, type RemoteRevision, type RemoteVaultStorage, type SyncResult, type SyncState,
} from '../src/syncTypes';

async function testSodium(): Promise<Sodium> {
  await _sodium.ready;
  return _sodium as unknown as Sodium;
}

export const FAST_KDF: KdfParams = { ops: 1, mem: 8 * 1024 * 1024 };
export const PASSWORD = 'пароль-1';

/** Drive в памяти: один файл, управляемая version, внедряемые ошибки и паузы. Без сети. */
export class FakeRemoteStorage implements RemoteVaultStorage {
  fileId = 'file-1';
  json: string | null = null;
  version = 0;
  getInfoCalls = 0; downloadCalls = 0; uploadCalls = 0;
  maxConcurrent = 0;
  private concurrent = 0;
  /** Ошибка для следующего вызова операции ("info" | "download" | "upload"), одноразовая. */
  failNext = new Map<string, unknown>();
  /** Выполнить перед операцией (паузы, вмешательство другого устройства), одноразово. */
  before = new Map<string, () => Promise<void>>();

  /** Ревизии как в Drive: каждая загрузка — новая; текущую (последнюю) удалить нельзя. */
  revisions: RemoteRevision[] = [];
  revisionCalls = { list: 0, delete: 0 };
  /** Содержимое ревизий по id. */
  revisionJson = new Map<string, string>();

  /** «Другое устройство» записало файл в обход SyncEngine. */
  writeExternally(json: string) { this.json = json; this.version++; this.addRevision(); }
  private addRevision() {
    this.revisions.push({ id: 'rev-' + this.version, modifiedTime: this.version * 1000 });
    this.revisionJson.set('rev-' + this.version, this.json!);
  }
  async downloadRevision(fileId: string, revisionId: string, signal?: AbortSignal) {
    await this.enter('downloadRevision', signal);
    try {
      return fileId === this.fileId && this.revisions.some((r) => r.id === revisionId) ? this.revisionJson.get(revisionId) ?? null : null;
    } finally { this.concurrent--; }
  }

  async listRevisions(fileId: string, signal?: AbortSignal) {
    await this.enter('listRevisions', signal);
    try { this.revisionCalls.list++; return fileId === this.fileId ? [...this.revisions] : []; } finally { this.concurrent--; }
  }
  async deleteRevision(fileId: string, revisionId: string, signal?: AbortSignal) {
    await this.enter('deleteRevision', signal);
    try {
      this.revisionCalls.delete++;
      if (this.revisions[this.revisions.length - 1]?.id === revisionId) throw new RemoteStorageError('forbidden', 'Cannot delete the head revision.');
      this.revisions = this.revisions.filter((r) => r.id !== revisionId);
    } finally { this.concurrent--; }
  }

  private get info(): RemoteFileInfo { return { fileId: this.fileId, version: this.version, modifiedTime: this.version * 1000 }; }

  private async enter(op: string, signal?: AbortSignal) {
    this.maxConcurrent = Math.max(this.maxConcurrent, ++this.concurrent);
    try {
      const hook = this.before.get(op);
      if (hook) { this.before.delete(op); await hook(); }
      if (signal?.aborted) { const e = new Error('Aborted'); e.name = 'AbortError'; throw e; }
      if (this.failNext.has(op)) { const e = this.failNext.get(op); this.failNext.delete(op); throw e; }
    } catch (e) { this.concurrent--; throw e; }
  }

  async getInfo(signal?: AbortSignal) {
    await this.enter('info', signal);
    try { this.getInfoCalls++; return this.json === null ? null : this.info; } finally { this.concurrent--; }
  }
  async download(signal?: AbortSignal) {
    await this.enter('download', signal);
    try {
      this.downloadCalls++;
      if (this.json === null) throw new Error('404: no file');
      return { json: this.json, info: this.info };
    } finally { this.concurrent--; }
  }
  async upload(json: string, existing: RemoteFileInfo | null, signal?: AbortSignal) {
    await this.enter('upload', signal);
    try {
      this.uploadCalls++;
      if (existing === null) {
        if (this.json !== null) throw new Error('Test expects create only into empty Drive.');
        this.fileId = 'file-' + Math.random().toString(16).slice(2, 10);
      } else if (existing.fileId !== this.fileId || this.json === null) throw new Error('404: no such file');
      this.json = json;
      this.version++;
      this.addRevision();
      return this.info;
    } finally { this.concurrent--; }
  }
}

/** Локальная копия в памяти. */
export class MemoryLocalStore implements LocalVaultStorage {
  vault: string | null = null;
  state: SyncState = EMPTY_SYNC_STATE;
  vaultWrites = 0; stateWrites = 0;
  async read() { return this.vault; }
  async write(json: string) { this.vaultWrites++; this.vault = json; }
  async readState() { return this.state; }
  async writeState(state: SyncState) { this.stateWrites++; this.state = state; }
}

export const sodiumReady = () => testSodium();

/** Устройство = свой Vault + своя локальная копия + свой SyncEngine, общий Drive. */
export class Device {
  constructor(readonly vault: Vault, readonly local: MemoryLocalStore, readonly engine: SyncEngine) {}

  static async create(remote: RemoteVaultStorage, password: string): Promise<Device> {
    const sodium = await testSodium();
    const local = new MemoryLocalStore();
    const device = new Device(Vault.create(sodium, password, FAST_KDF), local,
      new SyncEngine({ remote, local, sodium: async () => sodium }));
    await device.engine.saveLocal(device.vault);
    return device;
  }

  static async openFromDrive(remote: RemoteVaultStorage, password: string): Promise<Device> {
    const sodium = await testSodium();
    const local = new MemoryLocalStore();
    const engine = new SyncEngine({ remote, local, sodium: async () => sodium });
    const vault = await engine.openRemote(password);
    if (!vault) throw new Error('Drive is empty');
    return new Device(vault, local, engine);
  }

  async edit(change: (v: Vault) => void) { change(this.vault); await this.engine.saveLocal(this.vault); }
  sync(): Promise<SyncResult> { return this.engine.sync(this.vault); }
  get titles(): string[] { return titlesOf(this.vault); }
  /** Что лежит в локальном файле (открыть его паролем). */
  async localTitles(password: string): Promise<string[]> {
    const v = Vault.open(await testSodium(), this.local.vault!, password);
    try { return titlesOf(v); } finally { v.lock(); }
  }
}

export const titlesOf = (v: Vault) => v.entriesList.map((e) => e.title).sort();

export async function titlesIn(json: string, password: string): Promise<string> {
  const v = Vault.open(await testSodium(), json, password);
  try { return titlesOf(v).join(','); } finally { v.lock(); }
}

export const entry = (title: string) => ({ title });

export interface FakeDriveItem {
  id: string; name: string; version: number; created: number; modified: number; trashed: boolean; parent: string; content: string; mimeType?: string; props: Record<string, string>;
}

/** Drive v3 REST в памяти на уровне fetch — ровно те вызовы, что делает GoogleDriveRemote. Без сети. */
export class FakeDrive {
  files: FakeDriveItem[] = [];
  get vaults(): FakeDriveItem[] { return this.files.filter((f) => f.mimeType !== FOLDER_MIME); }
  serverPageSize = 100;
  /** Ответы-ошибки для следующих запросов (по порядку), независимо от URL. */
  failNext: Array<{ status: number; reason?: string | null }> = [];
  /** Исключение транспорта для следующего запроса (нет сети). */
  throwNext: unknown = null;
  /** Ревизии по id файла: старые первыми, последняя — текущая. */
  revisions = new Map<string, Array<{ id: string; modified: number; content?: string }>>();
  requests: Array<{ method: string; url: string; headers: Record<string, string>; body?: string }> = [];
  private nextId = 100;

  add(id: string, json: string, version: number, created: number): FakeDriveItem {
    const item: FakeDriveItem = { id, name: 'vault.sanduq', version, created, modified: created, trashed: false, parent: 'folder-1', content: json, props: { sanduqVault: '1' } };
    this.files.push(item);
    return item;
  }

  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : undefined;
    this.requests.push({ method, url, headers: (init.headers ?? {}) as Record<string, string>, body });
    if (init.signal?.aborted) { const e = new Error('Aborted'); e.name = 'AbortError'; throw e; }
    if (this.throwNext) { const e = this.throwNext; this.throwNext = null; throw e; }
    const fail = this.failNext.shift();
    if (fail) return this.error(fail.status, fail.reason);

    const u = new URL(url);
    const q = u.searchParams;
    const path = u.pathname;
    if (path === '/drive/v3/files' && method === 'GET') return this.list(q);
    if (path === '/drive/v3/files' && method === 'POST') {
      const m = JSON.parse(body ?? '{}') as { name: string; mimeType: string; appProperties: Record<string, string> };
      expect(m).toEqual({ name: 'Sanduq', mimeType: FOLDER_MIME, appProperties: { sanduqFolder: '1' } });
      const folder: FakeDriveItem = { id: 'folder-' + this.nextId++, name: m.name, version: 1, created: Date.now(), modified: Date.now(), trashed: false, parent: 'root', content: '', mimeType: m.mimeType, props: m.appProperties };
      this.files.push(folder);
      return this.json(200, { id: folder.id });
    }
    const rev = /^\/drive\/v3\/files\/([^/]+)\/revisions(?:\/([^/]+))?$/.exec(path);
    if (rev) {
      const list = this.revisions.get(decodeURIComponent(rev[1])) ?? [];
      if (!this.files.some((f) => f.id === decodeURIComponent(rev[1]))) return this.error(404, 'notFound');
      if (method === 'GET' && !rev[2]) {
        const start = q.get('pageToken') ? Number(q.get('pageToken')) : 0;
        const size = Math.min(Number(q.get('pageSize') ?? 200), this.serverPageSize);
        const page = list.slice(start, start + size);
        const body: { revisions: unknown[]; nextPageToken?: string } = { revisions: page.map((r) => ({ id: r.id, modifiedTime: new Date(r.modified).toISOString() })) };
        if (start + page.length < list.length) body.nextPageToken = String(start + page.length);
        return this.json(200, body);
      }
      if (method === 'GET' && rev[2]) {
        const found = list.find((r) => r.id === decodeURIComponent(rev[2]));
        if (!found) return this.error(404, 'revisionNotFound');
        return q.get('alt') === 'media' ? new Response(found.content ?? '', { status: 200 }) : this.json(200, { id: found.id });
      }
      if (method === 'DELETE' && rev[2]) {
        const id = decodeURIComponent(rev[2]);
        if (list[list.length - 1]?.id === id) return this.error(403, 'cannotDeleteLastRevision');
        if (!list.some((r) => r.id === id)) return this.error(404, 'revisionNotFound');
        this.revisions.set(decodeURIComponent(rev[1]), list.filter((r) => r.id !== id));
        return new Response(null, { status: 204 });
      }
    }
    const media = /^\/drive\/v3\/files\/([^/]+)$/.exec(path);
    if (media) {
      const id = decodeURIComponent(media[1]);
      const file = this.files.find((f) => f.id === id && !f.trashed);
      if (!file) return this.error(404, 'notFound');
      if (method === 'GET' && q.get('alt') === 'media') return new Response(file.content, { status: 200 });
      if (method === 'DELETE') { this.files = this.files.filter((f) => f !== file); return new Response(null, { status: 204 }); }
    }
    const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(path);
    if (up && q.get('uploadType') === 'multipart') return this.multipart(up[1] ? decodeURIComponent(up[1]) : null, method, init, body ?? '');
    return this.error(400, 'unexpectedRequest');
  };

  private list(q: URLSearchParams): Response {
    expect(q.get('spaces')).toBe('drive');
    const query = q.get('q');
    if (query === FOLDER_QUERY) {
      const folders = this.files.filter((f) => f.mimeType === FOLDER_MIME && f.props.sanduqFolder === '1' && !f.trashed);
      return this.json(200, { files: folders.slice(0, 1).map((f) => ({ id: f.id })) });
    }
    expect(query).toBe(LIST_QUERY);
    const all = this.files.filter((f) => f.mimeType !== FOLDER_MIME && f.props.sanduqVault === '1' && !f.trashed);
    const start = q.get('pageToken') ? Number(q.get('pageToken')) : 0;
    const page = all.slice(start, start + this.serverPageSize);
    const json: { files: unknown[]; nextPageToken?: string } = { files: page.map(meta) };
    if (start + page.length < all.length) json.nextPageToken = String(start + page.length);
    return this.json(200, json);
  }

  private multipart(fileId: string | null, method: string, init: RequestInit, body: string): Response {
    const contentType = (init.headers as Record<string, string>)['Content-Type'];
    const boundary = /boundary=(.+)$/.exec(contentType)?.[1];
    expect(boundary).toBeTruthy();
    const parts = body.split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, '').replace(/\r\n$/, ''));
    expect(parts).toHaveLength(2);
    const [metaHeaders, metaBody] = parts[0].split('\r\n\r\n');
    expect(metaHeaders).toContain('application/json');
    const [dataHeaders, ...rest] = parts[1].split('\r\n\r\n');
    expect(dataHeaders).toContain('application/octet-stream');
    const content = rest.join('\r\n\r\n');
    const metadata = JSON.parse(metaBody) as { name?: string; parents?: string[]; mimeType?: string; appProperties?: Record<string, string> };
    let file: FakeDriveItem;
    if (fileId === null) {
      expect(method).toBe('POST');
      const folder = this.files.find((f) => f.mimeType === FOLDER_MIME);
      expect(metadata).toEqual({ name: 'vault.sanduq', parents: [folder?.id], mimeType: 'application/octet-stream', appProperties: { sanduqVault: '1' } });
      file = { id: 'new-' + this.nextId++, name: 'vault.sanduq', version: 1, created: Date.now(), modified: Date.now(), trashed: false, parent: folder!.id, content, props: { sanduqVault: '1' } };
      this.files.push(file);
    } else {
      expect(method).toBe('PATCH');
      const found = this.files.find((f) => f.id === fileId && !f.trashed);
      if (!found) return this.error(404, 'notFound');
      found.content = content;
      found.version++;
      found.modified = Date.now();
      file = found;
    }
    this.revisions.set(file.id, [...(this.revisions.get(file.id) ?? []), { id: 'r' + this.nextId++, modified: file.modified, content: file.content }]);
    return this.json(200, meta(file));
  }

  private error(status: number, reason?: string | null): Response {
    return this.json(status, { error: { code: status, message: 'fake error', errors: [{ reason: reason ?? 'error', message: 'fake error' }] } });
  }

  private json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }
}

function meta(f: FakeDriveItem) {
  return { id: f.id, version: String(f.version), modifiedTime: new Date(f.modified).toISOString(), createdTime: new Date(f.created).toISOString() };
}
