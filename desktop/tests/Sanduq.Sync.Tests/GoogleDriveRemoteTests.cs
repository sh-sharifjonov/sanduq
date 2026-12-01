using System.Net;
using System.Text;
using Google.Apis.Auth.OAuth2.Responses;
using Sanduq.Core;
using Sanduq.Core.Model;

namespace Sanduq.Sync.Tests;

/// <summary>GoogleDriveRemote на фейковом HTTP (FakeDriveHandler): маппинг ответов Drive, без сети.</summary>
public sealed class GoogleDriveRemoteTests : IDisposable
{
    private static readonly DateTimeOffset T0 = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);

    private readonly FakeDriveHandler _drive = new();
    private readonly GoogleDriveRemote _remote;

    public GoogleDriveRemoteTests() => _remote = _drive.CreateRemote();

    public void Dispose() => _remote.Dispose();

    [Fact]
    public async Task Empty_appdata_returns_null_info()
    {
        Assert.Null(await _remote.GetInfoAsync(default));
        Assert.Empty(await _remote.ListDuplicatesAsync(default));
    }

    [Fact]
    public async Task Account_email_comes_from_about_get()
    {
        Assert.Equal("user@example.com", await _remote.GetAccountEmailAsync(default));
        Assert.Contains(_drive.Requests, r => r.StartsWith("GET /drive/v3/about", StringComparison.Ordinal));
        _drive.AccountEmail = null;
        Assert.Null(await _remote.GetAccountEmailAsync(default));
    }

    [Fact]
    public async Task Account_email_errors_are_mapped()
    {
        _drive.FailNext.Enqueue((HttpStatusCode.Unauthorized, "authError"));
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.GetAccountEmailAsync(default));
        Assert.Equal(RemoteErrorKind.Unauthorized, e.Kind);
    }

    [Fact]
    public async Task Info_has_id_version_and_modified_time()
    {
        _drive.Add("abc", "{}", version: 42, T0);
        var info = await _remote.GetInfoAsync(default);
        Assert.Equal(new RemoteFileInfo("abc", 42, T0), info);
    }

    [Fact]
    public async Task Other_names_and_trashed_files_are_ignored()
    {
        _drive.Add("trashed", "{}", 1, T0).Trashed = true;
        _drive.Add("other", "{}", 1, T0).Name = "settings.json";
        Assert.Null(await _remote.GetInfoAsync(default));
    }

    [Fact]
    public async Task List_follows_pages_and_picks_oldest_by_created_time()
    {
        _drive.ServerPageSize = 2;
        _drive.Add("c", "{}", 1, T0.AddMinutes(3));
        _drive.Add("b", "{}", 1, T0.AddMinutes(2));
        _drive.Add("e", "{}", 1, T0.AddMinutes(5));
        _drive.Add("a", "{}", 7, T0.AddMinutes(1));   // на последней странице
        _drive.Add("d", "{}", 1, T0.AddMinutes(4));

        var info = await _remote.GetInfoAsync(default);
        Assert.Equal("a", info!.FileId);
        Assert.Equal(7, info.Version);
        Assert.Equal(["b", "c", "d", "e"], (await _remote.ListDuplicatesAsync(default)).Select(d => d.FileId));
        Assert.Equal(3 * 2, _drive.Requests.Count(r => r.StartsWith("GET /drive/v3/files?", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Same_created_time_tie_breaks_by_id()
    {
        _drive.Add("zz", "{}", 1, T0);
        _drive.Add("aa", "{}", 1, T0);
        Assert.Equal("aa", (await _remote.GetInfoAsync(default))!.FileId);
    }

    [Fact]
    public async Task Download_returns_content_of_main_file_with_its_info()
    {
        _drive.Add("new", "{\"n\":2}", 3, T0.AddDays(1));
        _drive.Add("old", "{\"n\":1}", 9, T0);
        var (json, info) = await _remote.DownloadAsync(default);
        Assert.Equal("{\"n\":1}", json);
        Assert.Equal("old", info.FileId);
        Assert.Equal(9, info.Version);
        Assert.Equal("{\"n\":2}", await _remote.DownloadDuplicateAsync("new", default));
    }

    [Fact]
    public async Task Upload_creates_in_appdata_then_updates_same_file()
    {
        var created = await _remote.UploadAsync("{\"v\":\"один\"}", existing: null, default);
        var file = Assert.Single(_drive.Files);
        Assert.Equal(created.FileId, file.Id);
        Assert.Equal("{\"v\":\"один\"}", Encoding.UTF8.GetString(file.Content));

        var updated = await _remote.UploadAsync("{\"v\":2}", created, default);
        Assert.Equal(created.FileId, updated.FileId);
        Assert.Equal(created.Version + 1, updated.Version);
        Assert.Equal("{\"v\":2}", Encoding.UTF8.GetString(Assert.Single(_drive.Files).Content));
        Assert.Equal(updated, await _remote.GetInfoAsync(default));
    }

    [Fact]
    public async Task Delete_duplicate_removes_it_and_ignores_missing()
    {
        _drive.Add("a", "{}", 1, T0);
        _drive.Add("b", "{}", 1, T0.AddSeconds(1));
        await _remote.DeleteDuplicateAsync("b", default);
        await _remote.DeleteDuplicateAsync("b", default);   // 404 — не ошибка
        Assert.Equal("a", Assert.Single(_drive.Files).Id);
    }

    public static TheoryData<HttpStatusCode, string?, RemoteErrorKind> StatusMapping => new()
    {
        { HttpStatusCode.Unauthorized, "authError", RemoteErrorKind.Unauthorized },
        { HttpStatusCode.Forbidden, "insufficientPermissions", RemoteErrorKind.Forbidden },
        { HttpStatusCode.Forbidden, "appNotAuthorizedToFile", RemoteErrorKind.Forbidden },
        { HttpStatusCode.Forbidden, "rateLimitExceeded", RemoteErrorKind.Transient },
        { HttpStatusCode.Forbidden, "userRateLimitExceeded", RemoteErrorKind.Transient },
        { HttpStatusCode.TooManyRequests, "rateLimitExceeded", RemoteErrorKind.Transient },
        { HttpStatusCode.InternalServerError, "backendError", RemoteErrorKind.Transient },
        { HttpStatusCode.BadGateway, null, RemoteErrorKind.Transient },
        { HttpStatusCode.ServiceUnavailable, "backendError", RemoteErrorKind.Transient },
        { HttpStatusCode.NotFound, "notFound", RemoteErrorKind.Transient },
    };

    [Theory, MemberData(nameof(StatusMapping))]
    public async Task List_errors_map_to_remote_error_kinds(HttpStatusCode status, string? reason, RemoteErrorKind kind)
    {
        _drive.FailNext.Enqueue((status, reason));
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.GetInfoAsync(default));
        Assert.Equal(kind, e.Kind);
    }

    [Theory, MemberData(nameof(StatusMapping))]
    public async Task Upload_errors_map_to_remote_error_kinds(HttpStatusCode status, string? reason, RemoteErrorKind kind)
    {
        _drive.FailNext.Enqueue((status, reason));
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.UploadAsync("{}", null, default));
        Assert.Equal(kind, e.Kind);
        Assert.Empty(_drive.Files);
    }

    [Theory, MemberData(nameof(StatusMapping))]
    public async Task Download_errors_map_to_remote_error_kinds(HttpStatusCode status, string? reason, RemoteErrorKind kind)
    {
        _drive.Add("a", "{}", 1, T0);
        var info = await _remote.GetInfoAsync(default);
        _drive.FailNext.Enqueue((status, reason));
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.DownloadDuplicateAsync(info!.FileId, default));
        Assert.Equal(kind, e.Kind);
    }

    [Fact]
    public async Task Update_of_deleted_file_is_transient_and_next_info_is_null()
    {
        var info = await _remote.UploadAsync("{}", null, default);
        _drive.Files.Clear();   // удалили в другом месте
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.UploadAsync("{}", info, default));
        Assert.Equal(RemoteErrorKind.Transient, e.Kind);
        Assert.Null(await _remote.GetInfoAsync(default));
    }

    [Fact]
    public async Task Network_failure_is_transient()
    {
        _drive.ThrowNext = new HttpRequestException("no route to host");
        var e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.GetInfoAsync(default));
        Assert.Equal(RemoteErrorKind.Transient, e.Kind);

        _drive.ThrowNext = new HttpRequestException("no route to host");
        e = await Assert.ThrowsAsync<RemoteStorageException>(() => _remote.UploadAsync("{}", null, default));
        Assert.Equal(RemoteErrorKind.Transient, e.Kind);
    }

    [Fact]
    public async Task Caller_cancellation_is_not_mapped()
    {
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _remote.GetInfoAsync(cts.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => _remote.UploadAsync("{}", null, cts.Token));
    }

    [Theory]
    [InlineData("invalid_grant", HttpStatusCode.BadRequest, RemoteErrorKind.Unauthorized)]
    [InlineData("invalid_client", HttpStatusCode.Unauthorized, RemoteErrorKind.Unauthorized)]
    [InlineData("internal_failure", HttpStatusCode.ServiceUnavailable, RemoteErrorKind.Transient)]
    public void Token_refresh_errors_map(string error, HttpStatusCode status, RemoteErrorKind kind)
    {
        var e = new TokenResponseException(new TokenErrorResponse { Error = error }, status);
        Assert.Equal(kind, GoogleDriveRemote.Map(e, default)!.Kind);
    }

    [Fact]
    public void Scope_is_drive_appdata_only()
    {
        Assert.Equal("https://www.googleapis.com/auth/drive.appdata", GoogleDriveRemote.Scope);
        Assert.Equal([GoogleDriveRemote.Scope], GoogleAuth.Scopes);
    }

    // ---- SyncEngine + GoogleDriveRemote ----

    private const string Pwd = "correct horse";

    [Fact]
    public async Task Engine_round_trip_two_devices()
    {
        using var a = Vault.Create(Pwd, TestSupport.FastKdf);
        var localA = new MemoryLocalStore();
        var engineA = new SyncEngine(_remote, localA);
        a.Data.Add(new VaultEntry { Title = "mail" });
        await engineA.SaveLocalAsync(a);
        Assert.Equal(SyncStatus.Uploaded, (await engineA.SyncAsync(a)).Status);

        using var remoteB = _drive.CreateRemote();
        var engineB = new SyncEngine(remoteB, new MemoryLocalStore());
        using var b = (await engineB.OpenRemoteAsync(Pwd))!;
        b.Data.Add(new VaultEntry { Title = "bank" });
        await engineB.SaveLocalAsync(b);
        Assert.Equal(SyncStatus.Uploaded, (await engineB.SyncAsync(b)).Status);

        Assert.Equal(SyncStatus.Merged, (await engineA.SyncAsync(a)).Status);
        Assert.Equal(["bank", "mail"], a.Data.Entries.Select(e => e.Title).Order());
        Assert.Single(_drive.Files);
    }

    [Fact]
    public async Task Engine_merges_duplicate_of_same_vault_and_deletes_it()
    {
        using var v = Vault.Create(Pwd, TestSupport.FastKdf);
        v.Data.Add(new VaultEntry { Title = "first" });
        _drive.Add("old", v.Save(), 5, T0);
        v.Data.Add(new VaultEntry { Title = "second" });
        _drive.Add("dup", v.Save(), 1, T0.AddSeconds(1));   // повтор создания после таймаута

        var engine = new SyncEngine(_remote, new MemoryLocalStore());
        using var opened = (await engine.OpenRemoteAsync(Pwd))!;
        Assert.Equal(["first"], opened.Data.Entries.Select(e => e.Title));

        var result = await engine.SyncAsync(opened);
        Assert.Equal(SyncStatus.Uploaded, result.Status);
        Assert.Equal(["first", "second"], opened.Data.Entries.Select(e => e.Title).Order());
        var main = Assert.Single(_drive.Files);
        Assert.Equal("old", main.Id);
        using var check = Vault.Open(Encoding.UTF8.GetString(main.Content), Pwd);
        Assert.Equal(["first", "second"], check.Data.Entries.Select(e => e.Title).Order());
    }

    [Fact]
    public async Task Engine_leaves_duplicate_of_other_vault_untouched()
    {
        using var mine = Vault.Create(Pwd, TestSupport.FastKdf);
        _drive.Add("old", mine.Save(), 1, T0);
        using var other = Vault.Create("other password", TestSupport.FastKdf);
        _drive.Add("foreign", other.Save(), 1, T0.AddSeconds(1));

        var engine = new SyncEngine(_remote, new MemoryLocalStore());
        using var opened = (await engine.OpenRemoteAsync(Pwd))!;
        Assert.True((await engine.SyncAsync(opened)).IsSuccess);
        Assert.Equal(["foreign", "old"], _drive.Files.Select(f => f.Id).Order());
    }

    [Fact]
    public async Task Engine_reports_offline_on_503_and_keeps_dirty()
    {
        using var v = Vault.Create(Pwd, TestSupport.FastKdf);
        var local = new MemoryLocalStore();
        var engine = new SyncEngine(_remote, local);
        await engine.SaveLocalAsync(v);
        _drive.FailNext.Enqueue((HttpStatusCode.ServiceUnavailable, "backendError"));
        var result = await engine.SyncAsync(v);
        Assert.Equal(SyncStatus.Offline, result.Status);
        Assert.True(local.State.Dirty);
        _drive.FailNext.Enqueue((HttpStatusCode.Unauthorized, null));
        Assert.Equal(SyncStatus.AuthRequired, (await engine.SyncAsync(v)).Status);
        _drive.FailNext.Enqueue((HttpStatusCode.Forbidden, "insufficientPermissions"));
        Assert.Equal(SyncStatus.AccessRevoked, (await engine.SyncAsync(v)).Status);
        Assert.Equal(SyncStatus.Uploaded, (await engine.SyncAsync(v)).Status);
    }
}
