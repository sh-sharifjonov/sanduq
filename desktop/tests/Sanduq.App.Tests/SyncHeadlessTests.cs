using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

namespace Sanduq.App.Tests;

/// <summary>Строка статуса в окне: слот внизу главного экрана, кнопки действий, диалог пароля.</summary>
public sealed class SyncHeadlessTests
{
    private static async Task<(MainWindow Window, StatusBarView Bar)> UnlockedWindowAsync(TestApp app)
    {
        await app.SeedVaultAsync();
        var window = App.CreateMainWindow(app.Services);
        window.Show();
        await ((MainWindowViewModel)window.DataContext!).StartAsync();
        var unlock = (UnlockViewModel)app.Navigation.Current!;
        unlock.Password = TestApp.GoodPassword;
        await unlock.UnlockCommand.ExecuteAsync(null);
        await ((VaultPlaceholderViewModel)app.Navigation.Current!).StatusBar.Started;
        Dispatcher.UIThread.RunJobs();
        var bar = Assert.Single(window.GetVisualDescendants().OfType<StatusBarView>());
        return (window, bar);
    }

    private static TextBlock StatusText(StatusBarView bar) =>
        bar.GetVisualDescendants().OfType<TextBlock>().Single(t => t.Name == "StatusText");

    private static Button Named(Control root, string name) =>
        root.GetVisualDescendants().OfType<Button>().Single(b => b.Name == name);

    [AvaloniaFact]
    public async Task MainScreen_ShowsStatusBar_NotSignedIn_WithSignInButton()
    {
        using var app = new TestApp();
        var (window, bar) = await UnlockedWindowAsync(app);

        Assert.Equal(SyncStrings.StatusNotSignedIn, StatusText(bar).Text);
        var action = Named(bar, "ActionButton");
        Assert.True(action.IsVisible);
        Assert.Equal(SyncStrings.ActionSignIn, action.Content);

        action.Command!.Execute(null);
        await ((SyncService)app.Get<ISyncService>()).LastRun;
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(SyncStrings.StatusSyncedJustNow, StatusText(bar).Text);
        Assert.False(action.IsVisible);
        window.Close();
    }

    [AvaloniaFact]
    public async Task NeedsPassword_DialogAppears_AndFocusesPassword()
    {
        using var app = new TestApp();
        app.Account.SignedIn = true;
        var (window, bar) = await UnlockedWindowAsync(app);
        StatusBarViewModelTests.ChangePasswordElsewhere(app);
        await app.Get<ISyncService>().SyncNowAsync();
        Dispatcher.UIThread.RunJobs();

        Named(bar, "ActionButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();

        var dialog = Assert.Single(bar.GetVisualDescendants().OfType<SyncPasswordDialogView>());
        Assert.True(dialog.IsVisible);
        var box = dialog.GetVisualDescendants().OfType<TextBox>().Single(t => t.Name == "PasswordBox");
        Assert.True(box.IsFocused);
        window.Close();
    }

    [AvaloniaFact]
    public async Task Lock_StopsSync()
    {
        using var app = new TestApp();
        app.Account.SignedIn = true;
        var (window, _) = await UnlockedWindowAsync(app);
        var sync = app.Get<ISyncService>();
        Assert.True(sync.IsStarted);

        ((VaultPlaceholderViewModel)app.Navigation.Current!).LockCommand.Execute(null);

        Assert.False(sync.IsStarted);
        window.Close();
    }
}
