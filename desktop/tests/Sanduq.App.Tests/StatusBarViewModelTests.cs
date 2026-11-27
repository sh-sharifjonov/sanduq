using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>Строка статуса синхронизации (UI.md §2): текст и действие для каждого состояния.</summary>
public sealed class StatusBarViewModelTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-11-27T09:00:00Z");

    private static string Format(SyncIndicator indicator, bool syncing = false, DateTimeOffset? last = null, DateTimeOffset? retry = null) =>
        StatusBarViewModel.Format(new SyncSnapshot(indicator, syncing, last, retry), Now);

    [Fact]
    public void Text_Synced_ShowsMinutesAgo()
    {
        Assert.Equal(SyncStrings.StatusSyncedJustNow, Format(SyncIndicator.Synced, last: Now.AddSeconds(-30)));
        Assert.Equal("● Синхронизировано 1 мин назад", Format(SyncIndicator.Synced, last: Now.AddMinutes(-1)));
        Assert.Equal("● Синхронизировано 42 мин назад", Format(SyncIndicator.Synced, last: Now.AddMinutes(-42.5)));
        Assert.Equal("● Синхронизировано 3 ч назад", Format(SyncIndicator.Synced, last: Now.AddHours(-3)));
        Assert.StartsWith("● Синхронизировано ", Format(SyncIndicator.Synced, last: Now.AddDays(-2)));
    }

    [Fact]
    public void Text_Syncing_OverridesLastState()
    {
        Assert.Equal(SyncStrings.StatusSyncing, Format(SyncIndicator.Synced, syncing: true, last: Now));
        Assert.Equal(SyncStrings.StatusSyncing, Format(SyncIndicator.Offline, syncing: true));
    }

    [Fact]
    public void Text_Offline_ShowsRetryCountdown()
    {
        Assert.Equal("○ Офлайн — изменения сохранены локально · повтор через 5 с",
            Format(SyncIndicator.Offline, retry: Now.AddSeconds(4.2)));
        Assert.Equal("○ Офлайн — изменения сохранены локально · повтор через 3 мин",
            Format(SyncIndicator.Offline, retry: Now.AddMinutes(2.5)));
        Assert.Equal(SyncStrings.StatusOffline, Format(SyncIndicator.Offline, retry: Now));
    }

    [Theory]
    [InlineData(SyncIndicator.NotSignedIn, nameof(SyncStrings.StatusNotSignedIn))]
    [InlineData(SyncIndicator.AuthRequired, nameof(SyncStrings.StatusAuthRequired))]
    [InlineData(SyncIndicator.AccessRevoked, nameof(SyncStrings.StatusAccessRevoked))]
    [InlineData(SyncIndicator.NeedsPassword, nameof(SyncStrings.StatusNeedsPassword))]
    [InlineData(SyncIndicator.RemoteMissing, nameof(SyncStrings.StatusRemoteMissing))]
    [InlineData(SyncIndicator.DifferentVault, nameof(SyncStrings.StatusDifferentVault))]
    [InlineData(SyncIndicator.UpdateRequired, nameof(SyncStrings.StatusUpdateRequired))]
    [InlineData(SyncIndicator.RemoteCorrupted, nameof(SyncStrings.StatusRemoteCorrupted))]
    [InlineData(SyncIndicator.Failed, nameof(SyncStrings.StatusFailed))]
    [InlineData(SyncIndicator.NeverSynced, nameof(SyncStrings.StatusNeverSynced))]
    public void Text_ForEachState(SyncIndicator indicator, string resource)
    {
        Assert.Equal(SyncStrings.ResourceManager.GetString(resource, SyncStrings.Culture), Format(indicator));
    }

    [Fact]
    public void AllIndicators_HaveText()
    {
        foreach (var indicator in Enum.GetValues<SyncIndicator>())
            Assert.False(string.IsNullOrWhiteSpace(Format(indicator)));
    }

    private static async Task<(TestApp App, SyncService Sync, StatusBarViewModel Bar, Vault Vault)> AttachedAsync(bool signedIn = true)
    {
        var (app, sync, vault) = await SyncServiceTests.UnlockedAsync(signedIn);
        var bar = app.Get<StatusBarViewModel>();
        bar.Attach();
        await bar.Started;
        return (app, sync, bar, vault);
    }

    [Fact]
    public async Task Attach_StartsSync_Detach_KeepsItRunning_LockStopsIt()
    {
        var (app, sync, bar, _) = await AttachedAsync();
        using var _app = app;

        Assert.True(sync.IsStarted);
        Assert.Equal(SyncIndicator.Synced, bar.Indicator);
        Assert.True(bar.IsOk);
        Assert.Null(bar.ActionText);
        Assert.True(bar.SyncCommand.CanExecute(null));

        // Уход с главного экрана (например, в Настройки) синк не останавливает (SYNC.md: стоп — при блокировке).
        bar.Detach();
        Assert.True(sync.IsStarted);

        app.Session.Lock();
        Assert.False(sync.IsStarted);
        Assert.Equal(SyncIndicator.Inactive, bar.Indicator);
    }

    [Fact]
    public async Task Text_UpdatesAsTimePasses()
    {
        var (app, _, bar, _) = await AttachedAsync();
        using var _app = app;
        var changed = new List<string?>();
        bar.PropertyChanged += (_, e) => changed.Add(e.PropertyName);

        Assert.Equal(SyncStrings.StatusSyncedJustNow, bar.Text);
        app.Time.Advance(TimeSpan.FromMinutes(2));

        Assert.Contains(nameof(StatusBarViewModel.Text), changed);
        Assert.Equal("● Синхронизировано 2 мин назад", bar.Text);
    }

    [Fact]
    public async Task Offline_ShowsCountdown_WithoutAction()
    {
        var (app, sync, bar, _) = await AttachedAsync();
        using var _app = app;
        app.Account.Drive.FailNext["info"] = new HttpRequestException("no network");

        await bar.SyncCommand.ExecuteAsync(null);

        Assert.Equal(SyncIndicator.Offline, bar.Indicator);
        Assert.Equal("○ Офлайн — изменения сохранены локально · повтор через 5 с", bar.Text);
        Assert.False(bar.HasAction);
        Assert.False(bar.IsWarning);
        app.Time.Advance(TimeSpan.FromSeconds(2));
        Assert.Equal("○ Офлайн — изменения сохранены локально · повтор через 3 с", bar.Text);
        await sync.LastRun;
    }

    [Fact]
    public async Task NotSignedIn_ActionSignsIn_AndSyncs()
    {
        var (app, _, bar, _) = await AttachedAsync(signedIn: false);
        using var _app = app;

        Assert.Equal(SyncIndicator.NotSignedIn, bar.Indicator);
        Assert.Equal(SyncStrings.ActionSignIn, bar.ActionText);
        Assert.True(bar.IsWarning);

        await bar.ActionCommand.ExecuteAsync(null);

        Assert.Equal(1, app.Account.SignInCalls);
        Assert.Equal(SyncIndicator.Synced, bar.Indicator);
        Assert.False(bar.IsSigningIn);
        Assert.Null(bar.ErrorMessage);
    }

    [Fact]
    public async Task SignIn_WithoutOAuthFile_ShowsSetupHint()
    {
        var (app, _, bar, _) = await AttachedAsync(signedIn: false);
        using var _app = app;
        app.Account.Configured = false;

        await bar.ActionCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorOAuthNotConfigured, bar.ErrorMessage);
        Assert.Contains("GOOGLE_SETUP.md", bar.ErrorMessage);
        Assert.Equal(SyncIndicator.NotSignedIn, bar.Indicator);
    }

    [Fact]
    public async Task SignIn_Failure_ShowsGenericError()
    {
        var (app, _, bar, _) = await AttachedAsync(signedIn: false);
        using var _app = app;
        app.Account.SignInError = new InvalidOperationException("access_denied: secret details");

        await bar.ActionCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorSignInFailed, bar.ErrorMessage);
    }

    [Theory]
    [InlineData(RemoteErrorKind.Unauthorized, SyncIndicator.AuthRequired, nameof(SyncStrings.ActionSignIn))]
    [InlineData(RemoteErrorKind.Forbidden, SyncIndicator.AccessRevoked, nameof(SyncStrings.ActionSignInAgain))]
    public async Task AuthErrors_OfferSignIn(RemoteErrorKind kind, SyncIndicator indicator, string action)
    {
        var (app, _, bar, _) = await AttachedAsync();
        using var _app = app;
        app.Account.Drive.FailNext["info"] = new RemoteStorageException(kind, "test");

        await bar.SyncCommand.ExecuteAsync(null);
        Assert.Equal(indicator, bar.Indicator);
        Assert.Equal(SyncStrings.ResourceManager.GetString(action, SyncStrings.Culture), bar.ActionText);

        await bar.ActionCommand.ExecuteAsync(null);
        Assert.Equal(1, app.Account.SignInCalls);
        Assert.Equal(SyncIndicator.Synced, bar.Indicator);
    }

    [Fact]
    public async Task NeedsPassword_ActionOpensDialog_RightPasswordClosesIt()
    {
        var (app, _, bar, _) = await AttachedAsync();
        using var _app = app;
        ChangePasswordElsewhere(app);
        await bar.SyncCommand.ExecuteAsync(null);
        Assert.Equal(SyncIndicator.NeedsPassword, bar.Indicator);
        Assert.Equal(SyncStrings.ActionEnterPassword, bar.ActionText);

        await bar.ActionCommand.ExecuteAsync(null);
        var dialog = Assert.IsType<SyncPasswordDialogViewModel>(bar.PasswordDialog);
        dialog.Password = SyncServiceTests.OtherPassword;
        await dialog.SubmitCommand.ExecuteAsync(null);

        Assert.Null(bar.PasswordDialog);
        Assert.Equal(SyncIndicator.Synced, bar.Indicator);
    }

    [Fact]
    public async Task RemoteMissing_ActionAsksConfirmation_ConfirmRecreates_CancelDoesNot()
    {
        var (app, _, bar, _) = await AttachedAsync();
        using var _app = app;
        app.Account.Drive.Delete();
        await bar.SyncCommand.ExecuteAsync(null);
        Assert.Equal(SyncIndicator.RemoteMissing, bar.Indicator);
        Assert.Equal(SyncStrings.ActionRecreate, bar.ActionText);

        await bar.ActionCommand.ExecuteAsync(null);
        Assert.True(bar.IsConfirmingRecreate);
        bar.CancelRecreateCommand.Execute(null);
        Assert.False(bar.IsConfirmingRecreate);
        Assert.Null(app.Account.Drive.Json);

        await bar.ActionCommand.ExecuteAsync(null);
        await bar.ConfirmRecreateCommand.ExecuteAsync(null);
        Assert.False(bar.IsConfirmingRecreate);
        Assert.NotNull(app.Account.Drive.Json);
        Assert.Equal(SyncIndicator.Synced, bar.Indicator);
    }

    [Theory]
    [InlineData("""{"format":"sanduq","version":99}""", SyncIndicator.UpdateRequired)]
    [InlineData("""{"format":"sanduq","version":1}""", SyncIndicator.RemoteCorrupted)]
    public async Task UnreadableRemote_IsWarning_WithoutAction(string remote, SyncIndicator indicator)
    {
        var (app, _, bar, _) = await AttachedAsync();
        using var _app = app;
        app.Account.Drive.WriteExternally(remote);

        await bar.SyncCommand.ExecuteAsync(null);

        Assert.Equal(indicator, bar.Indicator);
        Assert.True(bar.IsWarning);
        Assert.False(bar.HasAction);
    }

    [Fact]
    public async Task DifferentVault_IsWarning_WithoutAction()
    {
        var (app, sync, bar, _) = await AttachedAsync();
        using var _app = app;
        using (var foreign = Vault.Create(SyncServiceTests.OtherPassword, TestApp.FastKdf))
            app.Account.Drive.WriteExternally(foreign.Save());
        await bar.SyncCommand.ExecuteAsync(null);
        await sync.MergeWithPasswordAsync(SyncServiceTests.OtherPassword);

        Assert.Equal(SyncIndicator.DifferentVault, bar.Indicator);
        Assert.Equal(SyncStrings.StatusDifferentVault, bar.Text);
        Assert.False(bar.HasAction);
    }

    internal static void ChangePasswordElsewhere(TestApp app)
    {
        using var other = Vault.Open(app.Account.Drive.Json!, TestApp.GoodPassword);
        other.ChangePassword(SyncServiceTests.OtherPassword, TestApp.FastKdf);
        app.Account.Drive.WriteExternally(other.Save());
    }
}
