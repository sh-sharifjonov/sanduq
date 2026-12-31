// Общий Google Drive для e2e: подмножество HTTP API v3, которым пользуется GoogleDriveRemote, плюс проверка токена.
// Веб приходит сюда через перехват запросов браузера, Android — через fetch. Ничего незнакомого не «прощаем»:
// неизвестный запрос — 501 и запись в `unexpected`, тест после каждого сценария требует пустого списка.
//
// Как в настоящем Drive v3: `version` — строка, растёт при любом изменении файла; условной записи (ETag / If-Match) нет;
// каждая загрузка содержимого — новая ревизия; текущую ревизию удалить нельзя.
import { randomUUID } from 'crypto';

export interface HttpRequest { method: string; url: string; headers: Record<string, string>; body: string }
export interface HttpResponse { status: number; type: string; body: string }

interface Revision { id: string; modifiedTime: string; content: string }
interface DriveFile {
  id: string; name: string; mimeType: string; parents: string[]; appProperties: Record<string, string>;
  createdTime: string; modifiedTime: string; version: string; trashed: boolean; revisions: Revision[];
}

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const json = (body: unknown, status = 200): HttpResponse => ({ status, type: 'application/json; charset=UTF-8', body: JSON.stringify(body) });
const fail = (status: number, reason: string) => json({ error: { code: status, errors: [{ reason }] } }, status);

export class FakeDrive {
  readonly files = new Map<string, DriveFile>();
  /** Всё, что клиенты загрузили, — чтобы проверить, что открытого текста там нет. */
  readonly uploads: string[] = [];
  readonly unexpected: string[] = [];
  /** Ждать перед обработкой загрузки содержимого: тест так сводит две записи «одновременно». */
  beforeUpload: (token: string) => Promise<void> = async () => undefined;
  private readonly tokens = new Map<string, string>();
  private lastTime = 0;

  issueToken(clientId: string): string {
    const token = `e2e-token-${randomUUID()}`;
    this.tokens.set(token, clientId);
    return token;
  }

  /** Единственный файл хранилища в Drive (не папка). */
  vaultFile(): DriveFile {
    const found = [...this.files.values()].filter((f) => f.appProperties.sanduqVault === '1');
    if (found.length !== 1) throw new Error(`Expected one vault file in Drive, got ${found.length}.`);
    return found[0]!;
  }

  /** Конверт файла: незашифрованные поля формата. */
  envelope(): { version: number; vaultId: string; kid: string } {
    return JSON.parse(this.vaultFile().revisions.at(-1)!.content) as { version: number; vaultId: string; kid: string };
  }

  async handle(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url);
    if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/tokeninfo' && req.method === 'GET') {
      const aud = this.tokens.get(url.searchParams.get('access_token') ?? '');
      return aud ? json({ aud, scope: SCOPE, expires_in: '3599' }) : fail(400, 'invalid_token');
    }
    if (url.origin !== 'https://www.googleapis.com') return this.unknown(req);
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!this.tokens.has(token)) return fail(401, 'authError');

    const fields = url.searchParams.get('fields') ?? '';
    const upload = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname);
    if (upload && url.searchParams.get('uploadType') === 'multipart') {
      await this.beforeUpload(token);
      const { metadata, content } = multipart(req);
      this.uploads.push(content);
      if (req.method === 'POST' && !upload[1]) return json(pick(this.create(metadata, content), fields));
      if (req.method === 'PATCH' && upload[1]) {
        const file = this.files.get(upload[1]);
        if (!file) return fail(404, 'notFound');
        this.write(file, content);
        return json(pick(file, fields));
      }
      return this.unknown(req);
    }

    const path = /^\/drive\/v3\/(about|files)(?:\/([^/]+))?(\/revisions)?(?:\/([^/]+))?$/.exec(url.pathname);
    if (!path) return this.unknown(req);
    const [, root, id, revisions, revisionId] = path;
    if (root === 'about' && !id && req.method === 'GET') return json({ user: { emailAddress: 'e2e@example.com' } });
    if (root !== 'files') return this.unknown(req);
    if (!id) {
      if (req.method === 'GET') return this.list(url, fields) ?? this.unknown(req);
      if (req.method === 'POST') return json(pick(this.create(JSON.parse(req.body) as Partial<DriveFile>, null), fields));
      return this.unknown(req);
    }
    const file = this.files.get(id);
    if (!file) return fail(404, 'notFound');
    if (revisions) {
      if (req.method === 'GET' && !revisionId) return json({ revisions: file.revisions.map((r) => ({ id: r.id, modifiedTime: r.modifiedTime })) });
      if (req.method === 'DELETE' && revisionId) {
        const at = file.revisions.findIndex((r) => r.id === revisionId);
        if (at < 0) return fail(404, 'notFound');
        if (at === file.revisions.length - 1) return fail(403, 'cannotDeleteHeadRevision');
        file.revisions.splice(at, 1);
        return { status: 204, type: 'text/plain', body: '' };
      }
      return this.unknown(req);
    }
    if (req.method === 'GET' && url.searchParams.get('alt') === 'media')
      return { status: 200, type: 'application/octet-stream', body: file.revisions.at(-1)!.content };
    return this.unknown(req);
  }

  private unknown(req: HttpRequest): HttpResponse {
    const { origin, pathname } = new URL(req.url);   // без строки запроса: в ней может быть токен
    this.unexpected.push(`${req.method} ${origin}${pathname}`);
    return fail(501, 'notImplementedByFake');
  }

  /** files.list: условия `q` разбираются буквально; незнакомое условие — null (→ 501). */
  private list(url: URL, fields: string): HttpResponse | null {
    let found = [...this.files.values()];
    for (const term of (url.searchParams.get('q') ?? '').split(/ and (?![^{]*\})/)) {
      const property = /^appProperties has \{ key='(\w+)' and value='(\w+)' \}$/.exec(term);
      const mime = /^mimeType = '([^']+)'$/.exec(term);
      if (property) found = found.filter((f) => f.appProperties[property[1]!] === property[2]);
      else if (mime) found = found.filter((f) => f.mimeType === mime[1]);
      else if (term === 'trashed = false') found = found.filter((f) => !f.trashed);
      else return null;
    }
    found.sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    const inner = /files\(([^)]*)\)/.exec(fields)?.[1] ?? '';
    return json({ files: found.slice(0, Number(url.searchParams.get('pageSize') ?? 100)).map((f) => pick(f, inner)) });
  }

  private create(meta: Partial<DriveFile>, content: string | null): DriveFile {
    const time = this.time();
    const file: DriveFile = {
      id: randomUUID(), name: meta.name ?? 'Untitled', mimeType: meta.mimeType ?? 'application/octet-stream', parents: meta.parents ?? ['root'],
      appProperties: meta.appProperties ?? {}, createdTime: time, modifiedTime: time, version: '1', trashed: false, revisions: [],
    };
    this.files.set(file.id, file);
    if (content !== null) this.write(file, content);
    return file;
  }

  private write(file: DriveFile, content: string): void {
    file.modifiedTime = this.time();
    file.version = String(Number(file.version) + 2);   // «растёт», но не обязательно на единицу
    file.revisions.push({ id: randomUUID(), modifiedTime: file.modifiedTime, content });
  }

  /** Часы Drive: строго возрастают. */
  private time(): string {
    this.lastTime = Math.max(Date.now(), this.lastTime + 1);
    return new Date(this.lastTime).toISOString();
  }
}

/** Частичный ответ: только запрошенные поля; без `fields` Drive отдаёт минимум, и версии в нём нет. */
function pick(file: DriveFile, fields: string): Record<string, unknown> {
  const names = fields === '' ? ['id', 'name', 'mimeType'] : fields.split(',');
  return Object.fromEntries(names.map((n) => [n, file[n as keyof DriveFile]]));
}

function multipart(req: HttpRequest): { metadata: Partial<DriveFile>; content: string } {
  const boundary = /^multipart\/related; boundary=(.+)$/.exec(req.headers['content-type'] ?? '')?.[1];
  const parts = boundary ? req.body.split(`--${boundary}`).slice(1, -1).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4, -2)) : [];
  if (parts.length !== 2) throw new Error('Malformed multipart upload.');
  return { metadata: JSON.parse(parts[0]!) as Partial<DriveFile>, content: parts[1]! };
}
