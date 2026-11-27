using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Tests;

/// <summary>Диалог «пароль изменён на другом устройстве».</summary>
public sealed class SyncPasswordDialogViewModelTests
{
    private static async Task<(TestApp App, SyncService Sync, SyncPasswordDialogViewModel Dialog, Func<int> Closed)> NeedsPasswordAsync()
    {
        var (app, sync, _) = await SyncServiceTests.UnlockedAsync();
        await sync.StartAsync();
        StatusBarViewModelTests.ChangePasswordElsewhere(app);
        await sync.SyncNowAsync();
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
        var closed = 0;
        return (app, sync, new SyncPasswordDialogViewModel(sync, () => closed++), () => closed);
    }

    [Fact]
    public async Task WrongPassword_ShowsError_StaysOpen_ClearsPassword()
    {
        var (app, sync, dialog, closed) = await NeedsPasswordAsync();
        using var _app = app;

        dialog.Password = "not the right password";
        await dialog.SubmitCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorWrongPassword, dialog.ErrorMessage);
        Assert.Equal("", dialog.Password);
        Assert.False(dialog.IsBusy);
        Assert.Equal(0, closed());
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
    }

    [Fact]
    public async Task RightPassword_Merges_AndCloses()
    {
        var (app, sync, dialog, closed) = await NeedsPasswordAsync();
        using var _app = app;

        dialog.Password = SyncServiceTests.OtherPassword;
        await dialog.SubmitCommand.ExecuteAsync(null);

        Assert.Equal(1, closed());
        Assert.Null(dialog.ErrorMessage);
        Assert.Equal("", dialog.Password);
        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
    }

    [Fact]
    public async Task EmptyPassword_DoesNothing()
    {
        var (app, sync, dialog, closed) = await NeedsPasswordAsync();
        using var _app = app;

        await dialog.SubmitCommand.ExecuteAsync(null);

        Assert.Equal(0, closed());
        Assert.Null(dialog.ErrorMessage);
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
    }

    [Fact]
    public async Task Cancel_ClosesAndClearsPassword()
    {
        var (app, sync, dialog, closed) = await NeedsPasswordAsync();
        using var _app = app;
        dialog.Password = "typed something";

        dialog.CancelCommand.Execute(null);

        Assert.Equal(1, closed());
        Assert.Equal("", dialog.Password);
        Assert.Equal(SyncIndicator.NeedsPassword, sync.Snapshot.Indicator);
    }

    [Fact]
    public async Task Submit_AfterLock_Closes()
    {
        var (app, sync, dialog, closed) = await NeedsPasswordAsync();
        using var _app = app;
        sync.Stop();

        dialog.Password = SyncServiceTests.OtherPassword;
        await dialog.SubmitCommand.ExecuteAsync(null);

        Assert.Equal(1, closed());
        Assert.Equal("", dialog.Password);
    }
}
