using System.Net;
using System.Text;
using Google;
using Google.Apis.Auth.OAuth2.Responses;
using Google.Apis.Drive.v3;
using Google.Apis.Http;
using Google.Apis.Services;
using Google.Apis.Upload;
using DriveFile = Google.Apis.Drive.v3.Data.File;

namespace Sanduq.Sync;

/// <summary>
/// <see cref="IRemoteVaultStorage"/> поверх Google Drive v3: файл <c>appDataFolder/vault.sanduq</c>
/// (scope <c>drive.appdata</c>, SYNC.md «Drive REST»). Все ошибки Drive и OAuth переводятся в
/// <see cref="RemoteStorageException"/> (SYNC.md «Ошибки»); отмена — <see cref="OperationCanceledException"/>.
/// </summary>
/// <remarks>
/// <para>Несколько файлов с именем <c>vault.sanduq</c>: основной — самый старый по <c>createdTime</c>
/// (при равенстве — меньший id, Ordinal), с ним работают Get/Download/Upload; остальные видны через
/// <see cref="ListDuplicatesAsync"/> — их сливает и удаляет <see cref="SyncEngine"/>.</para>
/// <para>401: <c>UserCredential</c> сам обновляет access token и повторяет запрос; если и после этого 401
/// или refresh-токен отозван (<c>invalid_grant</c>) — <see cref="RemoteErrorKind.Unauthorized"/>.
/// Повторов при 5xx библиотека не делает (<c>ExponentialBackOffPolicy.None</c>) — задержку повтора
/// задаёт <see cref="SyncBackoff"/>.</para>
/// <para>Содержимое файла и токены в сообщения исключений не попадают.</para>
/// </remarks>
public sealed class GoogleDriveRemote : IRemoteVaultStorage, IDisposable
{
    public const string FileName = "vault.sanduq";
    public const string AppDataFolder = "appDataFolder";
    public const string MimeType = "application/octet-stream";
    /// <summary>Единственный scope приложения (CLAUDE.md: не расширять).</summary>
    public const string Scope = DriveService.ScopeConstants.DriveAppdata;

    private const string InfoFields = "id,version,modifiedTime,createdTime";
    private const string ListQuery = "name = '" + FileName + "' and trashed = false";
    private const int PageSize = 100;

    private static readonly UTF8Encoding Utf8NoBom = new(encoderShouldEmitUTF8Identifier: false);

    private readonly DriveService _service;

    /// <param name="credential">Обычно <c>UserCredential</c> (см. <see cref="GoogleAuth"/>).</param>
    public GoogleDriveRemote(IConfigurableHttpClientInitializer credential)
        : this(CreateInitializer(credential, httpClientFactory: null)) { }

    /// <summary>Для тестов: свой <see cref="IHttpClientFactory"/> (фейковый HttpMessageHandler, без сети).</summary>
    internal GoogleDriveRemote(BaseClientService.Initializer initializer) => _service = new DriveService(initializer);

    internal static BaseClientService.Initializer CreateInitializer(IConfigurableHttpClientInitializer? credential,
        IHttpClientFactory? httpClientFactory) => new()
    {
        HttpClientInitializer = credential,
        HttpClientFactory = httpClientFactory ?? new HttpClientFactory(),
        ApplicationName = "Sanduq",
        DefaultExponentialBackOffPolicy = ExponentialBackOffPolicy.None,
    };

    public async Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct)
    {
        var files = await ListAsync(ct);
        return files.Count == 0 ? null : files[0];
    }

    /// <summary><c>about.get</c> (<c>fields=user/emailAddress</c>) доступен со scope <c>drive.appdata</c> — scope не расширяется.</summary>
    public async Task<string?> GetAccountEmailAsync(CancellationToken ct)
    {
        try
        {
            var request = _service.About.Get();
            request.Fields = "user/emailAddress";
            var about = await request.ExecuteAsync(ct);
            return string.IsNullOrWhiteSpace(about.User?.EmailAddress) ? null : about.User.EmailAddress;
        }
        catch (Exception e) when (Map(e, ct) is { } mapped) { throw mapped; }
    }

    public async Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct)
    {
        // Сначала метаданные, потом содержимое: содержимое может оказаться новее версии, но не старее —
        // худший случай — лишнее слияние на следующем синке, а не потеря чужих изменений.
        var info = await GetInfoAsync(ct)
            ?? throw new RemoteStorageException(RemoteErrorKind.Transient, "vault.sanduq disappeared from Drive.");
        return (await DownloadContentAsync(info.FileId, ct), info);
    }

    public async Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(json);
        using var content = new MemoryStream(Utf8NoBom.GetBytes(json), writable: false);
        ResumableUpload<DriveFile, DriveFile> upload;
        if (existing is null)
        {
            var create = _service.Files.Create(
                new DriveFile { Name = FileName, Parents = [AppDataFolder], MimeType = MimeType }, content, MimeType);
            create.Fields = InfoFields;
            upload = create;
        }
        else
        {
            var update = _service.Files.Update(new DriveFile(), existing.FileId, content, MimeType);
            update.Fields = InfoFields;
            upload = update;
        }

        DriveFile? result = null;
        upload.ResponseReceived += file => result = file;
        IUploadProgress progress;
        try { progress = await upload.UploadAsync(ct); }
        catch (Exception e) when (Map(e, ct) is { } mapped) { throw mapped; }

        if (progress.Status != UploadStatus.Completed)
        {
            ct.ThrowIfCancellationRequested();
            var error = progress.Exception ?? new InvalidOperationException("Upload did not complete.");
            throw Map(error, ct) ?? new RemoteStorageException(RemoteErrorKind.Transient, "Drive upload failed.", error);
        }
        return ToInfo(result ?? upload.ResponseBody
            ?? throw new RemoteStorageException(RemoteErrorKind.Transient, "Drive returned no file metadata."));
    }

    public async Task<IReadOnlyList<RemoteFileInfo>> ListDuplicatesAsync(CancellationToken ct)
    {
        var files = await ListAsync(ct);
        return files.Count <= 1 ? [] : files.Skip(1).ToList();
    }

    public Task<string> DownloadDuplicateAsync(string fileId, CancellationToken ct) => DownloadContentAsync(fileId, ct);

    public async Task DeleteDuplicateAsync(string fileId, CancellationToken ct)
    {
        try { await _service.Files.Delete(fileId).ExecuteAsync(ct); }
        catch (GoogleApiException e) when (e.HttpStatusCode == HttpStatusCode.NotFound) { }
        catch (Exception e) when (Map(e, ct) is { } mapped) { throw mapped; }
    }

    public void Dispose() => _service.Dispose();

    /// <summary>Все <c>vault.sanduq</c> в appDataFolder (все страницы), основной — первый.</summary>
    private async Task<List<RemoteFileInfo>> ListAsync(CancellationToken ct)
    {
        var files = new List<(RemoteFileInfo Info, DateTimeOffset Created)>();
        string? pageToken = null;
        try
        {
            do
            {
                var request = _service.Files.List();
                request.Spaces = AppDataFolder;
                request.Q = ListQuery;
                request.Fields = $"nextPageToken,files({InfoFields})";
                request.PageSize = PageSize;
                request.PageToken = pageToken;
                var page = await request.ExecuteAsync(ct);
                foreach (var file in page.Files ?? [])
                    files.Add((ToInfo(file), file.CreatedTimeDateTimeOffset ?? DateTimeOffset.MaxValue));
                pageToken = page.NextPageToken;
            } while (!string.IsNullOrEmpty(pageToken));
        }
        catch (Exception e) when (Map(e, ct) is { } mapped) { throw mapped; }

        return files
            .OrderBy(f => f.Created)
            .ThenBy(f => f.Info.FileId, StringComparer.Ordinal)
            .Select(f => f.Info)
            .ToList();
    }

    private async Task<string> DownloadContentAsync(string fileId, CancellationToken ct)
    {
        try
        {
            using var buffer = new MemoryStream();
            var progress = await _service.Files.Get(fileId).DownloadAsync(buffer, ct);
            if (progress.Status != Google.Apis.Download.DownloadStatus.Completed)
            {
                ct.ThrowIfCancellationRequested();
                var error = progress.Exception ?? new InvalidOperationException("Download did not complete.");
                throw Map(error, ct) ?? new RemoteStorageException(RemoteErrorKind.Transient, "Drive download failed.", error);
            }
            return Utf8NoBom.GetString(buffer.GetBuffer(), 0, (int)buffer.Length);
        }
        catch (RemoteStorageException) { throw; }
        catch (Exception e) when (Map(e, ct) is { } mapped) { throw mapped; }
    }

    private static RemoteFileInfo ToInfo(DriveFile file)
    {
        if (string.IsNullOrEmpty(file.Id) || file.Version is not { } version)
            throw new RemoteStorageException(RemoteErrorKind.Transient, "Drive returned incomplete file metadata.");
        return new RemoteFileInfo(file.Id, version, file.ModifiedTimeDateTimeOffset ?? DateTimeOffset.UnixEpoch);
    }

    /// <summary>
    /// Ошибка Drive/OAuth → <see cref="RemoteStorageException"/> по SYNC.md; <c>null</c> — не наша
    /// (отмена вызывающим и т.п.), пробросить как есть.
    /// </summary>
    internal static RemoteStorageException? Map(Exception e, CancellationToken ct)
    {
        if (ct.IsCancellationRequested && e is OperationCanceledException) return null;
        return e switch
        {
            RemoteStorageException r => r,
            GoogleApiException api => FromStatus(api.HttpStatusCode, api.Error?.Errors?.Select(x => x.Reason), api),
            TokenResponseException token => FromTokenError(token),
            HttpRequestException or TimeoutException or IOException => Transient("Drive is unreachable.", e),
            OperationCanceledException => Transient("Drive request timed out.", e),   // таймаут HttpClient
            _ => null,
        };
    }

    internal static RemoteStorageException FromStatus(HttpStatusCode status, IEnumerable<string?>? reasons, Exception inner)
    {
        var code = (int)status;
        if (status == HttpStatusCode.Unauthorized)
            return new RemoteStorageException(RemoteErrorKind.Unauthorized, "Google sign-in required (HTTP 401).", inner);
        if (status == HttpStatusCode.Forbidden)
        {
            // Лимиты Drive тоже приходят как 403 — это временная ошибка, а не отзыв доступа.
            var rateLimited = reasons?.Any(r => r is "rateLimitExceeded" or "userRateLimitExceeded") == true;
            return rateLimited
                ? Transient("Drive rate limit (HTTP 403).", inner)
                : new RemoteStorageException(RemoteErrorKind.Forbidden, "Access to Google Drive was revoked (HTTP 403).", inner);
        }
        // 404 — файл удалили между запросами: следующий синк увидит, что его нет (RemoteMissing).
        // 429, 5xx, 408 и прочее — повторить позже.
        return Transient($"Drive request failed (HTTP {code}).", inner);
    }

    private static RemoteStorageException FromTokenError(TokenResponseException e)
    {
        var status = e.StatusCode;
        if (status is { } s && ((int)s >= 500 || s == HttpStatusCode.TooManyRequests))
            return Transient("Google token endpoint is unavailable.", e);
        // invalid_grant (отозван / истёк), invalid_client, unauthorized_client — нужен вход заново.
        return new RemoteStorageException(RemoteErrorKind.Unauthorized, "Google sign-in required (token refresh failed).", e);
    }

    private static RemoteStorageException Transient(string message, Exception inner) =>
        new(RemoteErrorKind.Transient, message, inner);
}
