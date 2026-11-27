using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Core.Model;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>Триггеры синка (SYNC.md, «Когда синхронизировать»), debounce, backoff и итоги — на фейковом Drive и времени.</summary>
public sealed class SyncServiceTests
{
    internal const string OtherPassword = "another long master password";

    /// <summary>Хранилище открыто (как после Unlock), вход в Google выполнен.</summary>
    internal static async Task<(TestApp App, SyncService Sync, Vault Vault)> UnlockedAsync(bool signedIn = true)
    {
        var app = new TestApp();
        app.Account.SignedIn = signedIn;
        var vault = Vault.Create(TestApp.GoodPassword, TestApp.FastKdf);
        await app.Store.WriteVaultAsync(vault.Save(), CancellationToken.None);
        await app.Store.WriteStateAsync(SyncState.Empty with { Dirty = true }, CancellationToken.None);
        app.Session.Open(vault);
        return (app, (SyncService)app.Get<ISyncService>(), vault);
    }

    private static FakeRemoteStorage Drive(TestApp app) => app.Account.Drive;

    private static async Task AdvanceAsync(TestApp app, SyncService sync, TimeSpan by)
    {
        app.Time.Advance(by);
        await sync.LastRun;
    }

    private static async Task SaveEditAsync(TestApp app, SyncService sync, Vault vault, string title)
    {
        vault.Data.Add(new VaultEntry { Title = title });
        await app.Session.SaveAsync();   // SyncEngine.SaveLocalAsync (dirty) + Saved → debounce синка
    }

    [Fact]
    public async Task Start_SyncsImmediately_AndUploadsNewVault()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;

        await sync.StartAsync();

        Assert.Equal(1, Drive(app).UploadCalls);
        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.False(sync.Snapshot.IsSyncing);
        Assert.Equal(app.Time.GetUtcNow(), sync.Snapshot.LastSyncedAt);
        Assert.Equal(1, app.Account.PersistCalls);   // токен, полученный до разблокировки, переносится
    }

    [Fact]
    public async Task Start_WithoutGoogle_ShowsNotSignedIn_AndDoesNotTouchDrive()
    {
        var (app, sync, _) = await UnlockedAsync(signedIn: false);
        using var _app = app;

        await sync.StartAsync();

        Assert.Equal(SyncIndicator.NotSignedIn, sync.Snapshot.Indicator);
        Assert.Equal(0, Drive(app).GetInfoCalls);
    }

    [Fact]
    public async Task Saved_WritesLocallyAtOnce_AndSyncsTwoSecondsAfterLastSave()
    {
        var (app, sync, vault) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        var uploads = Drive(app).UploadCalls;

        await SaveEditAsync(app, sync, vault, "one");
        Assert.True((await app.Store.ReadStateAsync(CancellationToken.None)).Dirty);   // сразу локально, dirty
        app.Time.Advance(TimeSpan.FromSeconds(1.5));
        await SaveEditAsync(app, sync, vault, "two");                                  // debounce перезапускается
        app.Time.Advance(TimeSpan.FromSeconds(1.5));
        Assert.Equal(uploads, Drive(app).UploadCalls);

        await AdvanceAsync(app, sync, TimeSpan.FromSeconds(0.5));
        Assert.Equal(uploads + 1, Drive(app).UploadCalls);                            // один синк на обе правки
        Assert.False((await app.Store.ReadStateAsync(CancellationToken.None)).Dirty);
        using var remote = Vault.Open(Drive(app).Json!, TestApp.GoodPassword);
        Assert.Equal(["one", "two"], remote.Data.Entries.Select(e => e.Title).Order());
    }

    [Fact]
    public async Task Saved_BeforeStart_IsSavedLocally_WithoutSync()
    {
        var (app, sync, vault) = await UnlockedAsync();
        using var _app = app;

        await SaveEditAsync(app, sync, vault, "offline edit");
        app.Time.Advance(TimeSpan.FromMinutes(10));

        Assert.Equal(0, Drive(app).GetInfoCalls);
        using var local = Vault.Open((await app.Store.ReadVaultAsync(CancellationToken.None))!, TestApp.GoodPassword);
        Assert.Single(local.Data.Entries);
    }

    [Fact]
    public async Task Periodic_SyncsEveryFiveMinutes()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        var calls = Drive(app).GetInfoCalls;

        await AdvanceAsync(app, sync, TimeSpan.FromMinutes(4.9));
        Assert.Equal(calls, Drive(app).GetInfoCalls);
        await AdvanceAsync(app, sync, TimeSpan.FromMinutes(0.1));
        Assert.Equal(calls + 1, Drive(app).GetInfoCalls);
        await AdvanceAsync(app, sync, TimeSpan.FromMinutes(5));
        Assert.Equal(calls + 2, Drive(app).GetInfoCalls);
    }

    [Fact]
    public async Task WindowActivated_Syncs_NotMoreOftenThanThrottle()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        var calls = Drive(app).GetInfoCalls;

        sync.NotifyWindowActivated();   // только что синхронизировались
        await sync.LastRun;
        Assert.Equal(calls, Drive(app).GetInfoCalls);

        app.Time.Advance(SyncService.ActivationThrottle);
        sync.NotifyWindowActivated();
        await sync.LastRun;
        Assert.Equal(calls + 1, Drive(app).GetInfoCalls);
    }

    [Fact]
    public async Task SyncNow_RunsSync_AndShowsSyncedTime()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        app.Time.Advance(TimeSpan.FromMinutes(3));

        await sync.SyncNowAsync();

        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.Equal(app.Time.GetUtcNow(), sync.Snapshot.LastSyncedAt);   // UpToDate тоже обновляет время
    }

    [Fact]
    public async Task Offline_RetriesWithExponentialBackoff_ThenRecovers()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        Drive(app).FailNext["info"] = new HttpRequestException("no network");

        await sync.StartAsync();
        Assert.Equal(SyncIndicator.Offline, sync.Snapshot.Indicator);
        Assert.Equal(app.Time.GetUtcNow() + TimeSpan.FromSeconds(5), sync.Snapshot.RetryAt);
        Assert.True((await app.Store.ReadStateAsync(CancellationToken.None)).Dirty);

        Drive(app).FailNext["info"] = new RemoteStorageException(RemoteErrorKind.Transient, "503");
        await AdvanceAsync(app, sync, TimeSpan.FromSeconds(5));                   // первый повтор — снова ошибка
        Assert.Equal(SyncIndicator.Offline, sync.Snapshot.Indicator);
        Assert.Equal(app.Time.GetUtcNow() + TimeSpan.FromSeconds(10), sync.Snapshot.RetryAt);

        app.Time.Advance(TimeSpan.FromSeconds(9));
        Assert.Equal(0, Drive(app).UploadCalls);
        await AdvanceAsync(app, sync, TimeSpan.FromSeconds(1));                   // второй повтор — успех
        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.Null(sync.Snapshot.RetryAt);
        Assert.Equal(1, Drive(app).UploadCalls);

        var calls = Drive(app).GetInfoCalls;
        app.Time.Advance(TimeSpan.FromSeconds(20));                               // таймер повтора снят
        Assert.Equal(calls, Drive(app).GetInfoCalls);
    }

    [Fact]
    public async Task NeedsPassword_WrongPassword_KeepsState_RightPassword_Merges()
    {
        var (app, sync, vault) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        using (var other = Vault.Open(Drive(app).Json!, TestApp.GoodPassword))   // другое устройство сменило пароль
        {
            other.Data.Add(new VaultEntry { Title = "from other device" });
            other.ChangePassword(OtherPassword, TestApp.FastKdf);
            Drive(app).WriteExternally(other.Save());
        }

        await sync.SyncNowAsync();
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);

        var wrong = await sync.MergeWithPasswordAsync("wrong password, definitely");
        Assert.Equal(SyncStatus.WrongPassword, wrong.Status);
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
        Assert.Empty(vault.Data.Entries);

        var right = await sync.MergeWithPasswordAsync(OtherPassword);
        Assert.True(right.IsSuccess);
        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.Single(vault.Data.Entries);
        using var local = Vault.Open((await app.Store.ReadVaultAsync(CancellationToken.None))!, OtherPassword);
        Assert.Single(local.Data.Entries);
    }

    [Fact]
    public async Task DifferentVault_IsShown_AndNotAskedAgainForSameFile()
    {
        var (app, sync, vault) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        using (var foreign = Vault.Create(OtherPassword, TestApp.FastKdf))
            Drive(app).WriteExternally(foreign.Save());

        await sync.SyncNowAsync();
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
        var result = await sync.MergeWithPasswordAsync(OtherPassword);
        Assert.Equal(SyncStatus.DifferentVault, result.Status);
        Assert.Equal(SyncIndicator.DifferentVault, sync.Snapshot.Indicator);

        await AdvanceAsync(app, sync, SyncService.PeriodicInterval);
        Assert.Equal(SyncIndicator.DifferentVault, sync.Snapshot.Indicator);
        Assert.False(vault.IsLocked);
    }

    [Fact]
    public async Task RemoteMissing_RequiresConfirmation_ThenRecreates()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        Drive(app).Delete();

        await sync.SyncNowAsync();
        Assert.Equal(SyncIndicator.RemoteMissing, sync.Snapshot.Indicator);
        Assert.Null(Drive(app).Json);

        await sync.RecreateRemoteAsync();
        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.NotNull(Drive(app).Json);
    }

    [Theory]
    [InlineData("update", SyncIndicator.UpdateRequired)]
    [InlineData("corrupted", SyncIndicator.RemoteCorrupted)]
    [InlineData("401", SyncIndicator.AuthRequired)]
    [InlineData("403", SyncIndicator.AccessRevoked)]
    public async Task ErrorResults_MapToIndicator_AndDriveIsNotOverwritten(string kind, SyncIndicator expected)
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        switch (kind)
        {
            case "update": Drive(app).WriteExternally("""{"format":"sanduq","version":99}"""); break;
            case "corrupted": Drive(app).WriteExternally("""{"format":"sanduq","version":1,"kdf":"broken"}"""); break;
            case "401": Drive(app).FailNext["info"] = new RemoteStorageException(RemoteErrorKind.Unauthorized, "401"); break;
            case "403": Drive(app).FailNext["info"] = new RemoteStorageException(RemoteErrorKind.Forbidden, "403"); break;
        }
        var remoteBefore = Drive(app).Json;
        var uploads = Drive(app).UploadCalls;

        await sync.SyncNowAsync();

        Assert.Equal(expected, sync.Snapshot.Indicator);
        Assert.Equal(uploads, Drive(app).UploadCalls);
        Assert.Equal(remoteBefore, Drive(app).Json);
    }

    [Fact]
    public async Task SignIn_FromNotSignedIn_ConnectsAndSyncs()
    {
        var (app, sync, _) = await UnlockedAsync(signedIn: false);
        using var _app = app;
        await sync.StartAsync();

        await sync.SignInAsync(CancellationToken.None);

        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.Equal(1, Drive(app).UploadCalls);
    }

    [Fact]
    public async Task Stop_CancelsTimers_AndResetsState()
    {
        var (app, sync, vault) = await UnlockedAsync();
        using var _app = app;
        await sync.StartAsync();
        await SaveEditAsync(app, sync, vault, "pending");

        sync.Stop();
        var calls = Drive(app).GetInfoCalls;
        app.Time.Advance(TimeSpan.FromMinutes(30));
        sync.NotifyWindowActivated();
        await sync.SyncNowAsync();

        Assert.Equal(calls, Drive(app).GetInfoCalls);
        Assert.Equal(SyncSnapshot.Inactive, sync.Snapshot);
        Assert.False(sync.IsStarted);
    }

    [Fact]
    public async Task Start_AfterEarlierSync_ShowsLastSyncedTime_BeforeNetwork()
    {
        var (app, sync, _) = await UnlockedAsync();
        using var _app = app;
        var at = DateTimeOffset.Parse("2026-11-27T08:00:00Z");
        await app.Store.WriteStateAsync(new SyncState("file-x", 3, at, false), CancellationToken.None);
        app.Account.SignedIn = false;

        await sync.StartAsync();

        Assert.Equal(SyncIndicator.NotSignedIn, sync.Snapshot.Indicator);
        Assert.Equal(at, sync.Snapshot.LastSyncedAt);
    }
}
