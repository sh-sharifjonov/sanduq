using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Microsoft.Extensions.DependencyInjection;
using Avalonia.Media;
using Avalonia.Styling;
using Avalonia.VisualTree;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

[assembly: AvaloniaTestApplication(typeof(Sanduq.App.Tests.HeadlessTestApp))]

namespace Sanduq.App.Tests;

public static class HeadlessTestApp
{
    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>().UseHeadless(new AvaloniaHeadlessPlatformOptions());
}

public sealed class HeadlessTests
{
    private static async Task<MainWindow> StartAsync(TestApp app)
    {
        var window = App.CreateMainWindow(app.Services);
        window.Show();
        await ((MainWindowViewModel)window.DataContext!).StartAsync();
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();
        return window;
    }

    [AvaloniaFact]
    public async Task Window_Starts_OnWelcome()
    {
        using var app = new TestApp();
        var window = await StartAsync(app);

        Assert.True(window.IsVisible);
        Assert.Single(window.GetVisualDescendants().OfType<WelcomeView>());
        window.Close();
    }

    [AvaloniaFact]
    public async Task Window_WithVault_ShowsUnlock_AndFocusesPassword()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var window = await StartAsync(app);

        var view = Assert.Single(window.GetVisualDescendants().OfType<UnlockView>());
        var box = view.GetVisualDescendants().OfType<TextBox>().Single(t => t.Name == "PasswordBox");
        Assert.True(box.IsFocused);
        window.Close();
    }

    [AvaloniaFact]
    public async Task CreateButton_OpensCreateScreen()
    {
        using var app = new TestApp();
        var window = await StartAsync(app);

        var button = window.GetVisualDescendants().OfType<Button>().Single(b => b.Name == "CreateButton");
        button.Command!.Execute(null);
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();

        Assert.Single(window.GetVisualDescendants().OfType<CreateVaultView>());
        window.Close();
    }

    [AvaloniaTheory]
    [InlineData("Light", "#FFEDF1F0")]
    [InlineData("Dark", "#FF070B0B")]
    public async Task ThemeTokens_ApplyToWindowBackground(string variant, string expected)
    {
        using var app = new TestApp();
        Application.Current!.RequestedThemeVariant = variant == "Dark" ? ThemeVariant.Dark : ThemeVariant.Light;
        try
        {
            var window = await StartAsync(app);
            var brush = Assert.IsAssignableFrom<ISolidColorBrush>(window.Background);
            Assert.Equal(Color.Parse(expected), brush.Color);
            window.Close();
        }
        finally { Application.Current.RequestedThemeVariant = ThemeVariant.Default; }
    }

    [AvaloniaFact]
    public void ToastView_ShowsCountdown_FromDataTemplate()
    {
        using var app = new TestApp();
        var toast = app.Get<ToastViewModel>();
        var window = new Window { Content = toast, Width = 600, Height = 400 };
        window.Show();
        toast.ShowCountdown("Пароль скопирован", "очистится через {0} с", TimeSpan.FromSeconds(30));
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();

        var view = Assert.Single(window.GetVisualDescendants().OfType<ToastView>());
        Assert.True(view.IsVisible);
        var texts = view.GetVisualDescendants().OfType<TextBlock>().Where(t => t.Name is not null).ToDictionary(t => t.Name!, t => t.Text);
        Assert.Equal("Пароль скопирован", texts["MessageText"]);
        Assert.Equal("очистится через 30 с", texts["DetailText"]);
        var bar = view.GetVisualDescendants().OfType<ProgressBar>().Single();
        Assert.Equal(1.0, bar.Value, 2);

        toast.Hide();
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();
        Assert.False(view.IsVisible);
        window.Close();
    }
}

public sealed class AutoLockHeadlessTests
{
    private static async Task<(TestApp App, MainWindow Window)> StartUnlockedAsync(
        Sanduq.Platform.CommandModifierKey modifier = Sanduq.Platform.CommandModifierKey.Control)
    {
        var app = new TestApp(configure: s => s.AddSingleton(new Services.KeyboardShortcuts(modifier)));
        await app.SeedVaultAsync();
        var window = App.CreateMainWindow(app.Services);
        window.Show();
        await ((MainWindowViewModel)window.DataContext!).StartAsync();
        var unlock = Assert.IsType<UnlockViewModel>(app.Navigation.Current);
        unlock.Password = TestApp.GoodPassword;
        await unlock.UnlockCommand.ExecuteAsync(null);
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();
        Assert.Single(window.GetVisualDescendants().OfType<VaultView>());
        return (app, window);
    }

    [AvaloniaFact]
    public async Task CtrlL_LocksAndShowsUnlock()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            window.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Control);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();

            Assert.False(app.Session.IsUnlocked);
            Assert.Single(window.GetVisualDescendants().OfType<UnlockView>());
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task CmdL_OnMacModifier_Locks_CtrlL_DoesNot()
    {
        var (app, window) = await StartUnlockedAsync(Sanduq.Platform.CommandModifierKey.Meta);
        using (app)
        {
            window.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Control);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();
            Assert.True(app.Session.IsUnlocked);

            window.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Meta);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();
            Assert.False(app.Session.IsUnlocked);
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task CtrlL_FromSettingsPasswordBox_Locks()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            app.Navigation.NavigateTo<SettingsViewModel>();
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();
            var box = window.GetVisualDescendants().OfType<TextBox>().Single(t => t.Name == "OldPasswordBox");
            box.Focus();
            window.KeyTextInput("abc");
            window.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Control);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();

            Assert.False(app.Session.IsUnlocked);
            Assert.Single(window.GetVisualDescendants().OfType<UnlockView>());
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task SettingsScreen_Renders_AndThemeSwitchAppliesToWindow()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            try
            {
                app.Navigation.NavigateTo<SettingsViewModel>();
                Avalonia.Threading.Dispatcher.UIThread.RunJobs();
                Assert.Single(window.GetVisualDescendants().OfType<SettingsView>());
                var support = window.GetVisualDescendants().OfType<ItemsControl>().Single(i => i.Name == "SupportList");
                Assert.Equal(3, support.ItemCount);

                var vm = (SettingsViewModel)app.Navigation.Current!;
                vm.SelectedTheme = vm.ThemeOptions.Single(o => o.Value == Services.AppTheme.Dark);
                Avalonia.Threading.Dispatcher.UIThread.RunJobs();
                await vm.PendingSave;

                Assert.Equal(ThemeVariant.Dark, Application.Current!.RequestedThemeVariant);
                var brush = Assert.IsAssignableFrom<ISolidColorBrush>(window.Background);
                Assert.Equal(Color.Parse("#FF070B0B"), brush.Color);
                window.Close();
            }
            finally { Application.Current!.RequestedThemeVariant = ThemeVariant.Default; }
        }
    }
}
