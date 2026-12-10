using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Skia;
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
        AppBuilder.Configure<App>().UseSkia().UseHeadless(new AvaloniaHeadlessPlatformOptions { UseHeadlessDrawing = false });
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
    [InlineData("Light", "#FFF2F2F8")]
    [InlineData("Dark", "#FF0E0E1A")]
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

    [AvaloniaTheory]
    [InlineData("Light", "#FF3B3BD6", "#FFFFFFFF")]
    [InlineData("Dark", "#FF8E8EFF", "#FF0E0E1A")]
    public async Task DesignTokens_ResolveInBothThemes(string variant, string accentButton, string accentButtonText)
    {
        using var app = new TestApp();
        var theme = variant == "Dark" ? ThemeVariant.Dark : ThemeVariant.Light;
        Application.Current!.RequestedThemeVariant = theme;
        try
        {
            var window = await StartAsync(app);
            var res = Application.Current.Resources;
            foreach (var key in new[] { "BgBrush", "PanelBrush", "SunkenBrush", "BorderBrush", "BorderStrongBrush", "BorderFieldBrush", "FocusRingBrush", "TextBrush",
                "MutedBrush", "AccentBrush", "OnAccentBrush", "AccentSoftBrush", "AccentTextBrush", "OkBrush", "OkSoftBrush",
                "DangerBrush", "ScrimBrush", "FocusRing", "PanelShadow" })
                Assert.True(res.TryGetResource(key, theme, out var v) && v is not null, $"{variant}: нет токена {key}");
            Assert.True(res.TryGetResource("AccentButtonBackground", theme, out var bg));
            Assert.Equal(Color.Parse(accentButton), ((ISolidColorBrush)bg!).Color);
            Assert.True(res.TryGetResource("AccentButtonForeground", theme, out var fg));
            Assert.Equal(Color.Parse(accentButtonText), ((ISolidColorBrush)fg!).Color);
            foreach (var key in new[] { "UiFont", "MonoFont", "LogoFont" })
                Assert.True(res.TryGetResource(key, theme, out var f) && f is FontFamily, $"нет шрифта {key}");
            window.Close();
        }
        finally { Application.Current.RequestedThemeVariant = ThemeVariant.Default; }
    }

    [AvaloniaFact]
    public async Task Welcome_ShowsLogo_AndWindowHasIcon()
    {
        using var app = new TestApp();
        var window = await StartAsync(app);
        Assert.NotNull(window.Icon);
        Assert.Contains(window.GetVisualDescendants().OfType<TextBlock>(), t => t.Classes.Contains("logotype") && t.Text == "sanduq");
        window.Close();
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

    private static SettingsWindow OpenSettings(TestApp app)
    {
        var vault = Assert.IsType<VaultViewModel>(app.Navigation.Current);
        vault.OpenSettingsCommand.Execute(null);
        Avalonia.Threading.Dispatcher.UIThread.RunJobs();
        return Assert.IsType<SettingsWindow>(((Services.AvaloniaDialogService)app.Get<Services.IDialogService>()).SettingsWindow);
    }

    [AvaloniaFact]
    public async Task CtrlL_FromSettingsPasswordBox_Locks()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            var settings = OpenSettings(app);
            var box = settings.GetVisualDescendants().OfType<TextBox>().Single(t => t.Name == "OldPasswordBox");
            box.Focus();
            settings.KeyTextInput("abc");
            settings.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Control);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();

            Assert.False(app.Session.IsUnlocked);
            Assert.Single(window.GetVisualDescendants().OfType<UnlockView>());
            Assert.Null(((Services.AvaloniaDialogService)app.Get<Services.IDialogService>()).SettingsWindow);
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task Settings_IsSeparateWindow_SingleInstance_VaultStaysUsable()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            var dialogs = (Services.AvaloniaDialogService)app.Get<Services.IDialogService>();
            var settings = OpenSettings(app);

            Assert.NotSame(window, settings);
            Assert.True(settings.IsVisible);
            Assert.Equal("Настройки", settings.Title);
            Assert.True(settings.CanResize);
            Assert.Single(window.GetVisualDescendants().OfType<VaultView>());   // хранилище на месте
            Assert.Empty(window.GetVisualDescendants().OfType<TextBox>().Where(t => t.Name == "OldPasswordBox"));

            // Повторное открытие не плодит окон; кнопки «Назад» нет.
            Assert.IsType<VaultViewModel>(app.Navigation.Current).OpenSettingsCommand.Execute(null);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();
            Assert.Same(settings, dialogs.SettingsWindow);
            Assert.DoesNotContain(settings.GetVisualDescendants().OfType<Button>(), b => b.Name == "BackButton");

            settings.KeyPressQwerty(PhysicalKey.Escape, RawInputModifiers.None);
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();
            Assert.Null(dialogs.SettingsWindow);
            Assert.True(app.Session.IsUnlocked);
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task Lock_ClosesSettingsWindow_AndClearsTypedPasswords()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            var settings = OpenSettings(app);
            var vm = Assert.IsType<SettingsViewModel>(settings.DataContext);
            vm.OldPassword = "old typed";
            vm.NewPassword = "new typed";
            vm.ConfirmNewPassword = "new typed";

            app.Get<Services.IVaultLocker>().Lock();
            Avalonia.Threading.Dispatcher.UIThread.RunJobs();

            Assert.False(app.Session.IsUnlocked);
            Assert.Null(((Services.AvaloniaDialogService)app.Get<Services.IDialogService>()).SettingsWindow);
            Assert.False(settings.IsVisible);
            Assert.Equal("", vm.OldPassword);
            Assert.Equal("", vm.NewPassword);
            Assert.Equal("", vm.ConfirmNewPassword);
            window.Close();
        }
    }

    [AvaloniaFact]
    public async Task SettingsWindow_Renders_AndThemeSwitchAppliesToBothWindows()
    {
        var (app, window) = await StartUnlockedAsync();
        using (app)
        {
            try
            {
                var settings = OpenSettings(app);
                var support = settings.GetVisualDescendants().OfType<ItemsControl>().Single(i => i.Name == "SupportList");
                Assert.Equal(3, support.ItemCount);

                var vm = (SettingsViewModel)settings.DataContext!;
                vm.SelectedTheme = vm.ThemeOptions.Single(o => o.Value == Services.AppTheme.Dark);
                Avalonia.Threading.Dispatcher.UIThread.RunJobs();
                await vm.PendingSave;

                Assert.Equal(ThemeVariant.Dark, Application.Current!.RequestedThemeVariant);
                foreach (var w in new Window[] { window, settings })
                {
                    var brush = Assert.IsAssignableFrom<ISolidColorBrush>(w.Background);
                    Assert.Equal(Color.Parse("#FF0E0E1A"), brush.Color);
                }
                window.Close();
            }
            finally { Application.Current!.RequestedThemeVariant = ThemeVariant.Default; }
        }
    }
}
