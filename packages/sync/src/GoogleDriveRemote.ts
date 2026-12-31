// RemoteVaultStorage поверх Google Drive v3 через fetch: видимый файл Sanduq/vault.sanduq, scope drive.file (ADR 0009).
// Порт C# Sanduq.Sync.GoogleDriveRemote. Ошибки HTTP/сети → RemoteStorageError по docs/SYNC.md.
// Содержимое файла и токены в сообщения исключений не попадают. Сеть — только www.googleapis.com.
import {
  RemoteStorageError, SyncAbortError, isAbortError,
  type RemoteFileInfo, type RemoteRevision, type RemoteVaultStorage,
} from './syncTypes';

export const FILE_NAME = 'vault.sanduq';
export const FOLDER_NAME = 'Sanduq';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const MIME_TYPE = 'application/octet-stream';
/** Единственный scope приложения (CLAUDE.md: не расширять). */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ORIGIN = 'https://www.googleapis.com';
export const REQUEST_TIMEOUT_MS = 30_000;

const INFO_FIELDS = 'id,version,modifiedTime,createdTime';
// Файл ищем по свойству, а не по пути/имени: переименование и перенос пользователем не ломают поиск.
export const LIST_QUERY = "appProperties has { key='sanduqVault' and value='1' } and trashed = false";
export const FOLDER_QUERY = `appProperties has { key='sanduqFolder' and value='1' } and mimeType = '${FOLDER_MIME}' and trashed = false`;
const PAGE_SIZE = 100;

/** Источник access-токена. Реализация (GoogleAccount) сама бросает RemoteStorageError. */
export interface TokenProvider {
  getAccessToken(): Promise<string>;
  /** Получить новый токен после 401 (`stale` — отклонённый). Не вышло — RemoteStorageError('unauthorized'). */
  refreshAccessToken(stale: string): Promise<string>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface DriveFile { id?: string; version?: string | number; modifiedTime?: string; createdTime?: string }
interface ListedFile { info: RemoteFileInfo; created: number }

export class GoogleDriveRemote implements RemoteVaultStorage {
  constructor(
    private readonly tokens: TokenProvider,
    private readonly fetchFn: FetchLike = (url, init) => fetch(url, init),
    private readonly timeoutMs: number = REQUEST_TIMEOUT_MS,
  ) {}

  async getInfo(signal?: AbortSignal): Promise<RemoteFileInfo | null> {
    const files = await this.list(signal);
    return files[0] ?? null;
  }

  async download(signal?: AbortSignal): Promise<{ json: string; info: RemoteFileInfo }> {
    // Сначала метаданные, потом содержимое: содержимое может оказаться новее версии, но не старее —
    // худший случай — лишнее слияние на следующем синке, а не потеря чужих изменений.
    const info = await this.getInfo(signal);
    if (info === null) throw new RemoteStorageError('transient', 'vault.sanduq disappeared from Drive.');
    return { json: await this.downloadContent(info.fileId, signal), info };
  }

  async upload(json: string, existing: RemoteFileInfo | null, signal?: AbortSignal): Promise<RemoteFileInfo> {
    const metadata = existing === null
      ? { name: FILE_NAME, parents: [await this.ensureFolder(signal)], mimeType: MIME_TYPE, appProperties: { sanduqVault: '1' } }
      : {};
    const boundary = `sanduq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${MIME_TYPE}\r\n\r\n${json}\r\n--${boundary}--`;
    const path = existing === null ? '/upload/drive/v3/files' : `/upload/drive/v3/files/${encodeURIComponent(existing.fileId)}`;
    const res = await this.request(
      `${DRIVE_ORIGIN}${path}?uploadType=multipart&fields=${encodeURIComponent(INFO_FIELDS)}`,
      {
        method: existing === null ? 'POST' : 'PATCH',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      },
      signal,
    );
    return toInfo(await readJson(res));
  }

  async listDuplicates(signal?: AbortSignal): Promise<RemoteFileInfo[]> {
    return (await this.list(signal)).slice(1);
  }

  downloadDuplicate(fileId: string, signal?: AbortSignal): Promise<string> {
    return this.downloadContent(fileId, signal);
  }

  async deleteDuplicate(fileId: string, signal?: AbortSignal): Promise<void> {
    try {
      await this.request(`${DRIVE_ORIGIN}/drive/v3/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }, signal);
    } catch (e) {
      if (e instanceof RemoteStorageError && e.cause instanceof HttpStatusError && e.cause.status === 404) return;
      throw e;
    }
  }

  /** Все ревизии файла (все страницы), старые первыми; последняя — текущая. */
  async listRevisions(fileId: string, signal?: AbortSignal): Promise<RemoteRevision[]> {
    const out: RemoteRevision[] = [];
    let pageToken: string | undefined;
    do {
      let url = `${DRIVE_ORIGIN}/drive/v3/files/${encodeURIComponent(fileId)}/revisions` +
        `?fields=${encodeURIComponent('nextPageToken,revisions(id,modifiedTime)')}&pageSize=200`;
      if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
      const page = await readJson(await this.request(url, { method: 'GET' }, signal)) as
        { revisions?: Array<{ id?: string; modifiedTime?: string }>; nextPageToken?: string };
      for (const r of page.revisions ?? []) {
        const t = r.modifiedTime ? Date.parse(r.modifiedTime) : NaN;
        if (r.id && !Number.isNaN(t)) out.push({ id: r.id, modifiedTime: t });
      }
      pageToken = page.nextPageToken || undefined;
    } while (pageToken);
    return out.sort((a, b) => a.modifiedTime - b.modifiedTime);
  }

  async downloadRevision(fileId: string, revisionId: string, signal?: AbortSignal): Promise<string | null> {
    try {
      return await this.fetchText(`${DRIVE_ORIGIN}/drive/v3/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}?alt=media`, signal);
    } catch (e) {
      if (e instanceof RemoteStorageError && e.cause instanceof HttpStatusError && e.cause.status === 404) return null;
      throw e;
    }
  }

  async deleteRevision(fileId: string, revisionId: string, signal?: AbortSignal): Promise<void> {
    try {
      await this.request(`${DRIVE_ORIGIN}/drive/v3/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}`, { method: 'DELETE' }, signal);
    } catch (e) {
      if (e instanceof RemoteStorageError && e.cause instanceof HttpStatusError && e.cause.status === 404) return;
      throw e;
    }
  }

  /** Папка `Sanduq` в корне «Моего диска» (находим по свойству, нет — создаём). */
  private async ensureFolder(signal?: AbortSignal): Promise<string> {
    const url = `${DRIVE_ORIGIN}/drive/v3/files?spaces=drive&q=${encodeURIComponent(FOLDER_QUERY)}` +
      `&orderBy=createdTime&pageSize=1&fields=${encodeURIComponent('files(id)')}`;
    const found = await readJson(await this.request(url, { method: 'GET' }, signal)) as { files?: DriveFile[] };
    if (found.files?.[0]?.id) return found.files[0].id;
    const res = await this.request(`${DRIVE_ORIGIN}/drive/v3/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, appProperties: { sanduqFolder: '1' } }),
    }, signal);
    const id = ((await readJson(res)) as DriveFile).id;
    if (!id) throw new RemoteStorageError('transient', 'Drive returned incomplete file metadata.');
    return id;
  }

  /** Все файлы хранилища (свойство sanduqVault, все страницы), основной — первый. */
  private async list(signal?: AbortSignal): Promise<RemoteFileInfo[]> {
    const files: ListedFile[] = [];
    let pageToken: string | undefined;
    do {
      let url = `${DRIVE_ORIGIN}/drive/v3/files?spaces=drive` +
        `&q=${encodeURIComponent(LIST_QUERY)}` +
        `&fields=${encodeURIComponent(`nextPageToken,files(${INFO_FIELDS})`)}&pageSize=${PAGE_SIZE}`;
      if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
      const page = await readJson(await this.request(url, { method: 'GET' }, signal)) as
        { files?: DriveFile[]; nextPageToken?: string };
      for (const f of page.files ?? []) {
        const created = f.createdTime ? Date.parse(f.createdTime) : NaN;
        files.push({ info: toInfo(f), created: Number.isNaN(created) ? Number.POSITIVE_INFINITY : created });
      }
      pageToken = page.nextPageToken || undefined;
    } while (pageToken);

    // самый старый по createdTime, при равенстве — меньший id (Ordinal)
    files.sort((a, b) => (a.created === b.created ? 0 : a.created < b.created ? -1 : 1)
      || (a.info.fileId < b.info.fileId ? -1 : a.info.fileId > b.info.fileId ? 1 : 0));
    return files.map((f) => f.info);
  }

  private downloadContent(fileId: string, signal?: AbortSignal): Promise<string> {
    return this.fetchText(`${DRIVE_ORIGIN}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, signal);
  }

  private async fetchText(url: string, signal?: AbortSignal): Promise<string> {
    const res = await this.request(url, { method: 'GET' }, signal);
    try { return await res.text(); }
    catch (e) { throw mapTransport(e, signal); }
  }

  /** Запрос с Bearer-токеном; один повтор после 401 с обновлённым токеном. 2xx — Response, иначе RemoteStorageError. */
  private async request(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    if (!url.startsWith(`${DRIVE_ORIGIN}/`)) throw new Error('Refusing to call a non-Google host.');
    if (signal?.aborted) throw new SyncAbortError();
    let token = await this.tokens.getAccessToken();
    let res = await this.send(url, init, token, signal);
    if (res.status === 401) {
      token = await this.tokens.refreshAccessToken(token);
      res = await this.send(url, init, token, signal);
    }
    if (res.ok) return res;
    throw await fromResponse(res);
  }

  private async send(url: string, init: RequestInit, token: string, signal?: AbortSignal): Promise<Response> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), this.timeoutMs);
    const onAbort = () => timeout.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      return await this.fetchFn(url, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
        signal: timeout.signal,
      });
    } catch (e) {
      throw mapTransport(e, signal);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

/** Причина RemoteStorageError — HTTP-статус (без тела: в нём могут быть данные). */
export class HttpStatusError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); this.name = 'HttpStatusError'; }
}

/** Нет сети / таймаут → transient; отмена вызывающим — SyncAbortError (не маппится). */
function mapTransport(e: unknown, signal?: AbortSignal): Error {
  if (e instanceof RemoteStorageError) return e;
  if (signal?.aborted) return new SyncAbortError();
  if (isAbortError(e)) return new RemoteStorageError('transient', 'Drive request timed out.', e);
  return new RemoteStorageError('transient', 'Drive is unreachable.', e);
}

async function fromResponse(res: Response): Promise<RemoteStorageError> {
  let reasons: string[] = [];
  if (res.status === 403) {
    try {
      const body = await res.json() as { error?: { errors?: Array<{ reason?: string }> } };
      reasons = (body.error?.errors ?? []).map((x) => x.reason ?? '');
    } catch { /* тело не JSON — причина неизвестна */ }
  }
  return fromStatus(res.status, reasons);
}

/** HTTP-статус → RemoteStorageError (SYNC.md, «Ошибки HTTP»). */
export function fromStatus(status: number, reasons: readonly string[] = []): RemoteStorageError {
  const cause = new HttpStatusError(status);
  if (status === 401) return new RemoteStorageError('unauthorized', 'Google sign-in required (HTTP 401).', cause);
  if (status === 403) {
    // Лимиты Drive тоже приходят как 403 — это временная ошибка, а не отзыв доступа.
    return reasons.some((r) => r === 'rateLimitExceeded' || r === 'userRateLimitExceeded')
      ? new RemoteStorageError('transient', 'Drive rate limit (HTTP 403).', cause)
      : new RemoteStorageError('forbidden', 'Access to Google Drive was revoked (HTTP 403).', cause);
  }
  // 404 — файл удалили между запросами: следующий синк увидит, что его нет (remoteMissing).
  // 429, 5xx, 408 и прочее — повторить позже.
  return new RemoteStorageError('transient', `Drive request failed (HTTP ${status}).`, cause);
}

async function readJson(res: Response): Promise<unknown> {
  try { return await res.json(); }
  catch (e) { throw new RemoteStorageError('transient', 'Drive returned an unreadable response.', e); }
}

function toInfo(file: unknown): RemoteFileInfo {
  const f = (file ?? {}) as DriveFile;
  const version = typeof f.version === 'string' ? Number(f.version) : f.version;
  if (!f.id || typeof version !== 'number' || !Number.isSafeInteger(version))
    throw new RemoteStorageError('transient', 'Drive returned incomplete file metadata.');
  const modified = f.modifiedTime ? Date.parse(f.modifiedTime) : NaN;
  return { fileId: f.id, version, modifiedTime: Number.isNaN(modified) ? 0 : modified };
}
