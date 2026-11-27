using System.Text.Json.Nodes;
using Sanduq.Core;
using Sanduq.Core.Model;

namespace Sanduq.Sync.Tests;

/// <summary>Обязательные тесты из docs/SYNC.md («Тесты») + мьютекс, ошибки, служебные сценарии.</summary>
public class SyncEngineTests
{
    private const string Password = "пароль-1";
    private static VaultEntry Entry(string title) => new() { Title = title };

    private static string Titles(string json, string password)
    {
        using var v = Vault.Open(json, password);
        return string.Join(",", v.Data.Entries.Select(e => e.Title).Order());
    }

    /// <summary>Устройство A создало хранилище и загрузило его, B открыло его из Drive.</summary>
    private static async Task<(FakeRemoteStorage Drive, Device A, Device B)> TwoDevicesAsync()
    {
        var drive = new FakeRemoteStorage();
        var a = await Device.CreateAsync(drive, Password);
        await a.EditAsync(v => v.Data.Add(Entry("Mail")));
        Assert.Equal(SyncStatus.Uploaded, (await a.SyncAsync()).Status);
        var b = await Device.OpenFromDriveAsync(drive, Password);
        return (drive, a, b);
    }

    // 1
    [Fact]
    public async Task T1_EmptyDrive_CreatesFile()
    {
        var drive = new FakeRemoteStorage();
        using var a = await Device.CreateAsync(drive, Password);
        await a.EditAsync(v => v.Data.Add(Entry("Mail")));

        var r = await a.SyncAsync();

        Assert.Equal(SyncStatus.Uploaded, r.Status);
        Assert.True(r.IsSuccess);
        Assert.Equal(1, drive.UploadCalls);
        Assert.Equal("Mail", Titles(drive.Json!, Password));
        Assert.Equal(new SyncState(drive.FileId, drive.Version, a.Local.State.LastSyncedAt, false), a.Local.State);
        Assert.NotNull(a.Local.State.LastSyncedAt);
    }

    // 2
    [Fact]
    public async Task T2_NothingChanged_UpToDate_WithoutUploadOrDownload()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        var (uploads, downloads, version) = (drive.UploadCalls, drive.DownloadCalls, drive.Version);

        Assert.Equal(SyncStatus.UpToDate, (await a.SyncAsync()).Status);
        Assert.Equal(SyncStatus.UpToDate, (await b.SyncAsync()).Status);
        Assert.Equal(SyncStatus.UpToDate, (await a.SyncAsync()).Status);

        Assert.Equal((uploads, downloads, version), (drive.UploadCalls, drive.DownloadCalls, drive.Version));
        Assert.False(a.Local.State.Dirty);
    }

    // 3
    [Fact]
    public async Task T3_LocalEdit_Uploads()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));
        Assert.True(b.Local.State.Dirty);
        var downloads = drive.DownloadCalls;

        var r = await b.SyncAsync();

        Assert.Equal(SyncStatus.Uploaded, r.Status);
        Assert.Equal(downloads, drive.DownloadCalls);       // скачивать было незачем
        Assert.Equal("Mail,Wi-Fi", Titles(drive.Json!, Password));
        Assert.False(b.Local.State.Dirty);
        Assert.Equal(drive.Version, b.Local.State.LastSyncedVersion);
    }

    // 4
    [Fact]
    public async Task T4_RemoteEdit_MergedWithoutLosingLocal()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));
        await b.SyncAsync();
        await a.EditAsync(v => v.Data.Add(Entry("Server")));   // локальная правка, ещё не загружена

        var r = await a.SyncAsync();

        Assert.Equal(SyncStatus.Merged, r.Status);
        Assert.Equal(["Mail", "Server", "Wi-Fi"], a.Titles);
        Assert.Equal(["Mail", "Server", "Wi-Fi"], a.LocalTitles(Password));   // слияние сразу записано локально
        Assert.Equal("Mail,Server,Wi-Fi", Titles(drive.Json!, Password));
        Assert.Equal(new SyncState(drive.FileId, drive.Version, a.Local.State.LastSyncedAt, false), a.Local.State);

        Assert.Equal(SyncStatus.Merged, (await b.SyncAsync()).Status);
        Assert.Equal(["Mail", "Server", "Wi-Fi"], b.Titles);
    }

    // 5
    [Fact]
    public async Task T5_Race_BothUploaded_NextSyncGivesBothAllChanges()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await a.EditAsync(v => v.Data.Add(Entry("From A")));
        await b.EditAsync(v => v.Data.Add(Entry("From B")));

        // A и B прочитали одну версию; B успел загрузить, пока A загружал своё — в Drive осталось A.
        drive.Before["upload"] = async () => Assert.Equal(SyncStatus.Uploaded, (await b.SyncAsync()).Status);
        Assert.Equal(SyncStatus.Uploaded, (await a.SyncAsync()).Status);
        Assert.Equal("From A,Mail", Titles(drive.Json!, Password));          // правка B в Drive перезаписана…
        Assert.Equal(["From B", "Mail"], b.LocalTitles(Password));           // …но цела локально у B

        Assert.Equal(SyncStatus.Merged, (await b.SyncAsync()).Status);
        Assert.Equal(SyncStatus.Merged, (await a.SyncAsync()).Status);

        string[] all = ["From A", "From B", "Mail"];
        Assert.Equal(all, a.Titles);
        Assert.Equal(all, b.Titles);
        Assert.Equal(string.Join(",", all), Titles(drive.Json!, Password));
        Assert.Equal(SyncStatus.UpToDate, (await a.SyncAsync()).Status);
    }

    // 6
    [Fact]
    public async Task T6_PasswordChangedElsewhere_NeedsPassword_ThenSucceeds()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await b.EditAsync(v => { v.Data.Add(Entry("Wi-Fi")); v.ChangePassword("пароль-2"); });
        await b.SyncAsync();
        await a.EditAsync(v => v.Data.Add(Entry("Server")));
        var (driveJson, uploads) = (drive.Json, drive.UploadCalls);

        var r = await a.SyncAsync();

        Assert.Equal(SyncStatus.NeedsPassword, r.Status);
        Assert.Equal(driveJson, r.RemoteJson);
        Assert.Equal((driveJson, uploads), (drive.Json, drive.UploadCalls));   // Drive не тронут
        Assert.Equal(["Mail", "Server"], a.Titles);                          // локально ничего не изменилось
        Assert.True(a.Local.State.Dirty);

        Assert.Equal(SyncStatus.WrongPassword, (await a.Engine.MergeWithPasswordAsync(a.Vault, r.RemoteJson!, "не тот")).Status);
        Assert.Equal(["Mail", "Server"], a.Titles);

        var done = await a.Engine.MergeWithPasswordAsync(a.Vault, r.RemoteJson!, "пароль-2");

        Assert.Equal(SyncStatus.Merged, done.Status);
        Assert.Equal(["Mail", "Server", "Wi-Fi"], a.Titles);
        Assert.Equal(["Mail", "Server", "Wi-Fi"], a.LocalTitles("пароль-2"));
        Assert.Equal("Mail,Server,Wi-Fi", Titles(drive.Json!, "пароль-2"));
        Assert.Throws<WrongPasswordException>(() => Vault.Open(drive.Json!, Password));
        Assert.False(a.Local.State.Dirty);
    }

    // 7
    public static TheoryData<Exception> TransientErrors() => new()
    {
        new RemoteStorageException(RemoteErrorKind.Transient, "503"),
        new HttpRequestException("no network"),
        new TimeoutException(),
        new TaskCanceledException("HttpClient timeout"),
    };

    [Theory]
    [MemberData(nameof(TransientErrors))]
    public async Task T7_NetworkError_KeepsDirty_NextSyncCatchesUp(Exception error)
    {
        foreach (var op in new[] { "info", "download", "upload" })
        {
            var (drive, a, b) = await TwoDevicesAsync();
            using var _a = a; using var _b = b;
            await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));
            await b.SyncAsync();
            await a.EditAsync(v => v.Data.Add(Entry("Server")));
            drive.FailNext[op] = error;

            var r = await a.SyncAsync();

            Assert.Equal(SyncStatus.Offline, r.Status);
            Assert.Same(error, r.Error);
            Assert.Equal(SyncBackoff.Initial, r.RetryAfter);
            Assert.True(a.Local.State.Dirty);
            Assert.Contains("Server", a.LocalTitles(Password));
            Assert.Equal("Mail,Wi-Fi", Titles(drive.Json!, Password));

            Assert.Equal(SyncStatus.Merged, (await a.SyncAsync()).Status);
            Assert.Equal("Mail,Server,Wi-Fi", Titles(drive.Json!, Password));
            Assert.False(a.Local.State.Dirty);
        }
    }

    [Fact]
    public async Task Offline_RetryAfterGrowsExponentially_AndResetsAfterSuccess()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        var delays = new List<TimeSpan?>();
        for (var i = 0; i < 8; i++)
        {
            drive.FailNext["info"] = new HttpRequestException();
            delays.Add((await a.SyncAsync()).RetryAfter);
        }
        Assert.Equal([5, 10, 20, 40, 80, 160, 300, 300], delays.Select(d => d!.Value.TotalSeconds));

        Assert.Equal(SyncStatus.UpToDate, (await a.SyncAsync()).Status);
        drive.FailNext["info"] = new HttpRequestException();
        Assert.Equal(SyncBackoff.Initial, (await a.SyncAsync()).RetryAfter);
    }

    [Theory]
    [InlineData(RemoteErrorKind.Unauthorized, SyncStatus.AuthRequired)]
    [InlineData(RemoteErrorKind.Forbidden, SyncStatus.AccessRevoked)]
    public async Task AuthErrors_MapToStatus_KeepDirty_NoRetryTimer(RemoteErrorKind kind, SyncStatus expected)
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await a.EditAsync(v => v.Data.Add(Entry("Server")));
        drive.FailNext["upload"] = new RemoteStorageException(kind, "http error");

        var r = await a.SyncAsync();

        Assert.Equal(expected, r.Status);
        Assert.Null(r.RetryAfter);
        Assert.True(a.Local.State.Dirty);
        Assert.Equal(SyncStatus.Uploaded, (await a.SyncAsync()).Status);
    }

    // 8
    public static TheoryData<string, SyncStatus> BadRemoteFiles() => new()
    {
        { "garbage", SyncStatus.RemoteCorrupted },
        { "tampered-data", SyncStatus.RemoteCorrupted },
        { "newer-version", SyncStatus.UpdateRequired },
    };

    [Theory]
    [MemberData(nameof(BadRemoteFiles))]
    public async Task T8_CorruptedOrNewerRemote_DriveNotOverwritten(string kind, SyncStatus expected)
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        var node = JsonNode.Parse(drive.Json!)!;
        switch (kind)
        {
            case "tampered-data":
                var ct = Convert.FromBase64String(node["data"]!["ct"]!.GetValue<string>());
                ct[0] ^= 1;
                node["data"]!["ct"] = Convert.ToBase64String(ct);
                break;
            case "newer-version":
                node["version"] = 2;
                break;
        }
        var bad = kind == "garbage" ? "{not a vault" : node.ToJsonString();
        drive.WriteExternally(bad);
        await a.EditAsync(v => v.Data.Add(Entry("Server")));
        var (uploads, version) = (drive.UploadCalls, drive.Version);

        for (var i = 0; i < 2; i++)   // и повторный синк не перезаписывает
        {
            var r = await a.SyncAsync();
            Assert.Equal(expected, r.Status);
            Assert.IsAssignableFrom<VaultFormatException>(r.Error);
            Assert.False(r.IsSuccess);
        }

        Assert.Equal((bad, uploads, version), (drive.Json, drive.UploadCalls, drive.Version));
        Assert.Equal(["Mail", "Server"], a.Titles);
        Assert.Equal(["Mail", "Server"], a.LocalTitles(Password));
        Assert.True(a.Local.State.Dirty);
    }

    // 9
    [Fact]
    public async Task T9_DifferentVaultKey_Error_LocalDataIntact()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        // Другое хранилище — даже с тем же паролем у него другой vault key.
        using var other = await Device.CreateAsync(drive, Password);
        await other.EditAsync(v => v.Data.Add(Entry("Other")));
        var (localFile, driveJson, uploads) = (other.Local.Vault, drive.Json, drive.UploadCalls);

        var r = await other.SyncAsync();
        Assert.Equal(SyncStatus.NeedsPassword, r.Status);     // без пароля чужое не отличить от смены пароля

        var done = await other.Engine.MergeWithPasswordAsync(other.Vault, r.RemoteJson!, Password);

        Assert.Equal(SyncStatus.DifferentVault, done.Status);
        Assert.IsType<VaultException>(done.Error);
        Assert.Equal(["Other"], other.Titles);
        Assert.Equal(localFile, other.Local.Vault);
        Assert.Equal((driveJson, uploads), (drive.Json, drive.UploadCalls));
        Assert.Equal(["Mail"], a.Titles);
    }

    [Fact]
    public async Task MergeWithPassword_BadRemoteFile_ReportsStatus_ChangesNothing()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        var newer = JsonNode.Parse(drive.Json!)!;
        newer["version"] = 2;
        var before = a.Local.Vault;

        Assert.Equal(SyncStatus.UpdateRequired,
            (await a.Engine.MergeWithPasswordAsync(a.Vault, newer.ToJsonString(), Password)).Status);
        Assert.Equal(SyncStatus.RemoteCorrupted,
            (await a.Engine.MergeWithPasswordAsync(a.Vault, "{nope", Password)).Status);
        Assert.Equal(before, a.Local.Vault);
        Assert.Equal(["Mail"], a.Titles);
    }

    // ---- мьютекс: один синк одновременно, «ещё один прогон после текущего» ----

    [Fact]
    public async Task OneSyncAtATime_RequestsDuringRun_CoalesceIntoOneFollowUpRun()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        var entered = new TaskCompletionSource();
        var release = new TaskCompletionSource();
        drive.Before["info"] = async () => { entered.SetResult(); await release.Task; };
        var infoCalls = drive.GetInfoCalls;

        var first = a.SyncAsync();
        await entered.Task;
        await a.EditAsync(v => v.Data.Add(Entry("Server")));   // правка во время прогона
        var second = a.SyncAsync();
        var third = a.SyncAsync();
        Assert.False(first.IsCompleted);
        Assert.False(second.IsCompleted);
        release.SetResult();

        Assert.Equal(SyncStatus.Uploaded, (await first).Status);      // первый прогон загрузил и правку
        Assert.Equal(SyncStatus.UpToDate, (await second).Status);
        Assert.Same(second, third);                                     // повторные запросы схлопнуты
        Assert.Equal(infoCalls + 2, drive.GetInfoCalls);               // ровно два прогона
        Assert.Equal(1, drive.MaxConcurrent);
        Assert.Equal("Mail,Server", Titles(drive.Json!, Password));
    }

    [Fact]
    public async Task EditDuringUpload_StaysDirty_AndFollowUpRunUploadsIt()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await a.EditAsync(v => v.Data.Add(Entry("One")));
        Task<SyncResult>? followUp = null;
        var followUpGate = new TaskCompletionSource();
        drive.Before["upload"] = async () =>
        {
            // Снимок «One» уже сделан; сохранение «Two» и запрос синка приходят, пока идёт загрузка.
            await a.EditAsync(v => v.Data.Add(Entry("Two")));
            followUp = a.SyncAsync();
            drive.Before["info"] = () => followUpGate.Task;   // придержать второй прогон до проверок
        };

        Assert.Equal(SyncStatus.Uploaded, (await a.SyncAsync()).Status);
        Assert.Equal("Mail,One", Titles(drive.Json!, Password));
        Assert.True(a.Local.State.Dirty);                               // «Two» ещё не в Drive
        followUpGate.SetResult();

        Assert.Equal(SyncStatus.Uploaded, (await followUp!).Status);
        Assert.Equal("Mail,One,Two", Titles(drive.Json!, Password));
        Assert.False(a.Local.State.Dirty);
    }

    [Fact]
    public async Task Cancellation_Propagates_KeepsDirty_EngineStaysUsable()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await a.EditAsync(v => v.Data.Add(Entry("Server")));
        using var cts = new CancellationTokenSource();
        drive.Before["upload"] = () => { cts.Cancel(); return Task.CompletedTask; };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => a.Engine.SyncAsync(a.Vault, cts.Token));
        Assert.True(a.Local.State.Dirty);

        Assert.Equal(SyncStatus.Uploaded, (await a.SyncAsync()).Status);
    }

    // ---- служебные сценарии ----

    [Fact]
    public async Task RemoteDeleted_AfterSync_RemoteMissing_UploadOnlyAfterConfirmation()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        drive.Json = null;   // удалили в Drive

        var r = await a.SyncAsync();
        Assert.Equal(SyncStatus.RemoteMissing, r.Status);
        Assert.Null(drive.Json);

        Assert.Equal(SyncStatus.Uploaded, (await a.Engine.RecreateRemoteAsync(a.Vault)).Status);
        Assert.Equal("Mail", Titles(drive.Json!, Password));
        Assert.Equal(drive.FileId, a.Local.State.RemoteFileId);
        Assert.Equal(SyncStatus.Merged, (await b.SyncAsync()).Status);  // новый fileId — это изменение, а не «то же»
    }

    [Fact]
    public async Task SameVersionNumber_ButDifferentFileId_IsTreatedAsRemoteChange()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));
        drive.WriteExternally(b.Vault.Save());
        drive.FileId = "recreated";
        drive.Version = a.Local.State.LastSyncedVersion!.Value;

        Assert.Equal(SyncStatus.Merged, (await a.SyncAsync()).Status);
        Assert.Equal(["Mail", "Wi-Fi"], a.Titles);
    }

    [Fact]
    public async Task PasswordChangedHere_RemoteStillOldHeader_MergesAndUploadsNewPassword()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await a.EditAsync(v => v.ChangePassword("пароль-2"));
        await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));
        await b.SyncAsync();

        Assert.Equal(SyncStatus.Merged, (await a.SyncAsync()).Status);
        Assert.Equal("Mail,Wi-Fi", Titles(drive.Json!, "пароль-2"));
        Assert.Equal(SyncStatus.NeedsPassword, (await b.SyncAsync()).Status);
    }

    [Fact]
    public async Task OpenRemote_EmptyDrive_ReturnsNull_WrongPassword_Throws()
    {
        var drive = new FakeRemoteStorage();
        var local = new MemoryLocalStore();
        var engine = new SyncEngine(drive, local);
        Assert.Null(await engine.OpenRemoteAsync(Password));

        using var a = await Device.CreateAsync(drive, Password);
        await a.SyncAsync();
        await Assert.ThrowsAsync<WrongPasswordException>(() => engine.OpenRemoteAsync("не тот"));
        Assert.Null(local.Vault);
        Assert.Equal(SyncState.Empty, local.State);
    }

    [Fact]
    public async Task SyncState_PersistedOnEveryChange_AndEngineRestartsFromIt()
    {
        var (drive, a, b) = await TwoDevicesAsync();
        using var _a = a; using var _b = b;
        await b.EditAsync(v => v.Data.Add(Entry("Wi-Fi")));

        // «Перезапуск» устройства B: новый движок читает состояние из локального хранилища.
        var restarted = new SyncEngine(drive, b.Local);
        using var vault = Vault.Open(b.Local.Vault!, Password);
        Assert.True((await restarted.GetStateAsync()).Dirty);
        Assert.Equal(SyncStatus.Uploaded, (await restarted.SyncAsync(vault)).Status);
        Assert.Equal("Mail,Wi-Fi", Titles(drive.Json!, Password));
    }

    [Fact]
    public void Backoff_IsExponential_FromFiveSecondsToFiveMinutes()
    {
        Assert.Equal(TimeSpan.FromSeconds(5), SyncBackoff.Delay(1));
        Assert.Equal(TimeSpan.FromSeconds(10), SyncBackoff.Delay(2));
        Assert.Equal(TimeSpan.FromSeconds(160), SyncBackoff.Delay(6));
        Assert.Equal(TimeSpan.FromMinutes(5), SyncBackoff.Delay(7));
        Assert.Equal(TimeSpan.FromMinutes(5), SyncBackoff.Delay(int.MaxValue));
        Assert.Throws<ArgumentOutOfRangeException>(() => SyncBackoff.Delay(0));
    }
}
