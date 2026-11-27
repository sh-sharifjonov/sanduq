using Google.Apis.Auth.OAuth2.Responses;
using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Platform;
using Sanduq.Platform.OAuth;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

public sealed class SettingsViewModelTests
{
    private const string NewGoodPassword = "another long passphrase 42";

    private sealed class FakeTheme : IThemeService
    {
        public List<AppTheme> Calls { get; } = [];
        public AppTheme Applied { get; private set; }
        public void Apply(AppTheme theme) { Applied = theme; Calls.Add(theme); }
    }

    private sealed class FakeSaveDialog : IFileSaveDialog
    {
        public MemoryStream? Target { get; set; } = new();
        public string? SuggestedName { get; private set; }

        public Task<Stream?> OpenSaveStreamAsync(string suggestedFileName, CancellationToken ct = default)
        {
            SuggestedName = suggestedFileName;
            return Task.FromResult<Stream?>(Target);
        }
    }

    private sealed class FakeClipboardInfo(bool? supported) : IClipboardSupportInfo
    {
        public bool? IsSecretMarkerSupported => supported;
    }

    private static TestApp CreateApp(FakeTheme? theme = null, FakeSaveDialog? dialog = null,
        Action<IServiceCollection>? configure = null, Func<IServiceProvider, IVaultFactory>? factory = null) =>
        new(factory, services =>
        {
            services.AddSingleton<IThemeService>(theme ?? new FakeTheme());
            services.AddSingleton<IFileSaveDialog>(dialog ?? new FakeSaveDialog());
            configure?.Invoke(services);
        });

    private static async Task<SettingsViewModel> UnlockedSettingsAsync(TestApp app)
    {
        await app.SeedVaultAsync();
        var json = await app.Store.ReadVaultAsync(CancellationToken.None);
        app.Session.Open(Vault.Open(json!, TestApp.GoodPassword));
        return app.Show<SettingsViewModel>();
    }

    private static void FillPasswords(SettingsViewModel vm, string old, string @new, string confirm)
    {
        vm.OldPassword = old;
        vm.NewPassword = @new;
        vm.ConfirmNewPassword = confirm;
    }

    // --- Смена пароля ---

    [Fact]
    public async Task ChangePassword_WrongCurrent_ShowsError_FileUnchanged()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);
        var before = await app.Store.ReadVaultAsync(CancellationToken.None);
        FillPasswords(vm, "not the current one", NewGoodPassword, NewGoodPassword);

        await vm.ChangePasswordCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorWrongCurrentPassword, vm.PasswordError);
        Assert.Null(vm.PasswordMessage);
        Assert.Equal(before, await app.Store.ReadVaultAsync(CancellationToken.None));
        Assert.Equal("", vm.OldPassword);
        Assert.Equal("", vm.NewPassword);
        Assert.Equal("", vm.ConfirmNewPassword);
        Assert.False(vm.IsChangingPassword);
        Assert.True(app.Session.IsUnlocked);
    }

    [Fact]
    public async Task ChangePassword_NewPasswordsMismatch_ShowsError_NoArgon2()
    {
        GatedVaultFactory? gated = null;
        using var app = CreateApp(factory: _ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        var vm = await UnlockedSettingsAsync(app);
        var before = await app.Store.ReadVaultAsync(CancellationToken.None);
        FillPasswords(vm, TestApp.GoodPassword, NewGoodPassword, NewGoodPassword + "x");

        await vm.ChangePasswordCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorPasswordsMismatch, vm.PasswordError);
        Assert.Equal(0, gated!.Calls);
        Assert.Equal(before, await app.Store.ReadVaultAsync(CancellationToken.None));
        // Пароли не стираются при ошибке валидации — пользователь исправляет поле.
        Assert.Equal(NewGoodPassword, vm.NewPassword);
    }

    [Fact]
    public async Task ChangePassword_TooShortOrEmptyCurrent_ShowsError()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);

        FillPasswords(vm, TestApp.GoodPassword, "short", "short");
        await vm.ChangePasswordCommand.ExecuteAsync(null);
        Assert.Equal(string.Format(Strings.ErrorPasswordTooShort, 12), vm.PasswordError);

        FillPasswords(vm, "", NewGoodPassword, NewGoodPassword);
        await vm.ChangePasswordCommand.ExecuteAsync(null);
        Assert.Equal(Strings.ErrorCurrentPasswordRequired, vm.PasswordError);
    }

    [Fact]
    public async Task ChangePassword_Success_FileOpensWithNewPassword_AndMarkedDirty()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);
        app.Session.Current!.Data.Add(new Sanduq.Core.Model.VaultEntry { Title = "GitHub" });
        FillPasswords(vm, TestApp.GoodPassword, NewGoodPassword, NewGoodPassword);

        await vm.ChangePasswordCommand.ExecuteAsync(null);

        Assert.Null(vm.PasswordError);
        Assert.Equal(Strings.PasswordChanged, vm.PasswordMessage);
        var json = await app.Store.ReadVaultAsync(CancellationToken.None);
        using (var reopened = Vault.Open(json!, NewGoodPassword))
            Assert.Equal("GitHub", Assert.Single(reopened.Data.Entries).Title);
        Assert.Throws<WrongPasswordException>(() => Vault.Open(json!, TestApp.GoodPassword));
        Assert.True((await app.Store.ReadStateAsync(CancellationToken.None)).Dirty);
        Assert.True(app.Session.IsUnlocked);   // хранилище остаётся открытым
        Assert.Equal("", vm.OldPassword);
        Assert.Equal("", vm.NewPassword);
        Assert.Equal("", vm.ConfirmNewPassword);
    }

    [Fact]
    public async Task ChangePassword_Argon2RunsInBackground_RepeatIgnored()
    {
        GatedVaultFactory? gated = null;
        using var app = CreateApp(factory: _ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        var vm = await UnlockedSettingsAsync(app);
        FillPasswords(vm, TestApp.GoodPassword, NewGoodPassword, NewGoodPassword);

        var first = vm.ChangePasswordCommand.ExecuteAsync(null);
        await gated!.WaitEnteredAsync();
        Assert.True(vm.IsChangingPassword);
        Assert.False(vm.ChangePasswordCommand.CanExecute(null));
        vm.ChangePasswordCommand.Execute(null);

        gated.Release();
        await first;

        Assert.Equal(1, gated.Calls);
        Assert.Equal(Strings.PasswordChanged, vm.PasswordMessage);
    }

    [Fact]
    public async Task ChangePassword_LockedDuringCheck_DoesNotWrite()
    {
        GatedVaultFactory? gated = null;
        using var app = CreateApp(factory: _ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        var vm = await UnlockedSettingsAsync(app);
        var before = await app.Store.ReadVaultAsync(CancellationToken.None);
        FillPasswords(vm, TestApp.GoodPassword, NewGoodPassword, NewGoodPassword);

        var run = vm.ChangePasswordCommand.ExecuteAsync(null);
        await gated!.WaitEnteredAsync();
        app.Session.Lock();   // автоблокировка во время Argon2
        gated.Release();
        await run;

        Assert.Equal(Strings.ErrorVaultLocked, vm.PasswordError);
        Assert.Equal(before, await app.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task NavigatingAway_ClearsPasswords()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);
        FillPasswords(vm, "a", "b", "c");

        vm.BackCommand.Execute(null);

        Assert.IsType<VaultPlaceholderViewModel>(app.Navigation.Current);
        Assert.Equal("", vm.OldPassword);
        Assert.Equal("", vm.NewPassword);
        Assert.Equal("", vm.ConfirmNewPassword);
    }

    // --- Таймауты и тема ---

    [Fact]
    public async Task Timeouts_AreSavedImmediately()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);

        vm.IdleLockMinutes = 12;
        vm.ClipboardClearSeconds = 60;
        await vm.PendingSave;

        var reloaded = JsonSettingsService.ForPaths(app.Paths, new PrivateFileSystem(false)).Current;
        Assert.Equal(12, reloaded.IdleLockMinutes);
        Assert.Equal(60, reloaded.ClipboardClearSeconds);
        Assert.Equal(TimeSpan.FromSeconds(60), app.Get<IClipboardSettings>().ClipboardClearAfter);
        Assert.Equal(TimeSpan.FromMinutes(12), app.Get<AutoLockService>().IdleTimeout);
    }

    [Fact]
    public async Task Theme_AppliesImmediately_AndIsSaved()
    {
        var theme = new FakeTheme();
        using var app = CreateApp(theme);
        var vm = await UnlockedSettingsAsync(app);
        Assert.Equal(AppTheme.System, vm.SelectedTheme!.Value);
        Assert.Empty(theme.Calls);   // открытие экрана тему не трогает

        vm.SelectedTheme = vm.ThemeOptions.Single(o => o.Value == AppTheme.Dark);
        Assert.Equal([AppTheme.Dark], theme.Calls);
        await vm.PendingSave;

        Assert.Equal(AppTheme.Dark, app.Get<ISettingsService>().Current.Theme);
        var reopened = app.Show<SettingsViewModel>();
        Assert.Equal(AppTheme.Dark, reopened.SelectedTheme!.Value);
    }

    // --- Выход из Google ---

    [Fact]
    public async Task SignOut_DeletesGoogleTokenOnly()
    {
        using var app = CreateApp();
        var vm = await UnlockedSettingsAsync(app);
        var store = new SecretStoreDataStore(app.Secrets);
        await store.StoreAsync(GoogleAuth.UserId, new TokenResponse { RefreshToken = "test-refresh" });
        await app.Secrets.SetAsync("unrelated", [1, 2, 3]);

        await vm.SignOutCommand.ExecuteAsync(null);

        Assert.Null(await store.GetAsync<TokenResponse>(GoogleAuth.UserId));
        Assert.Equal(["unrelated"], app.Secrets.Keys);   // и индекс SecretStoreDataStore убран
        Assert.Equal(Strings.SignedOut, vm.AccountMessage);
    }

    // --- Экспорт ---

    [Fact]
    public async Task Export_WritesExactEncryptedFile()
    {
        var dialog = new FakeSaveDialog();
        using var app = CreateApp(dialog: dialog);
        var vm = await UnlockedSettingsAsync(app);
        var json = await app.Store.ReadVaultAsync(CancellationToken.None);
        var target = dialog.Target!;

        await vm.ExportCommand.ExecuteAsync(null);

        Assert.Equal(SettingsViewModel.ExportFileName, dialog.SuggestedName);
        Assert.Equal(System.Text.Encoding.UTF8.GetBytes(json!), target.ToArray());
        Assert.Equal(Strings.ExportDone, vm.ExportMessage);
        using (Vault.Open(System.Text.Encoding.UTF8.GetString(target.ToArray()), TestApp.GoodPassword)) { }
    }

    [Fact]
    public async Task Export_Cancelled_DoesNothing()
    {
        var dialog = new FakeSaveDialog { Target = null };
        using var app = CreateApp(dialog: dialog);
        var vm = await UnlockedSettingsAsync(app);

        await vm.ExportCommand.ExecuteAsync(null);

        Assert.Null(vm.ExportMessage);
        Assert.False(vm.IsExporting);
    }

    // --- Что поддерживается ---

    [Theory]
    [InlineData(true, true, true)]
    [InlineData(false, false, false)]
    [InlineData(true, false, null)]
    public void SupportItems_ReflectPlatform(bool osBacked, bool lockSupported, bool? clipboard)
    {
        using var app = CreateApp(configure: s =>
        {
            s.AddSingleton<ISecretStore>(new InMemorySecretStore(osBacked));
            s.AddSingleton<ISessionLockMonitor>(new FakeSessionLockMonitor(lockSupported));
            s.AddSingleton<IClipboardSupportInfo>(new FakeClipboardInfo(clipboard));
        });
        var vm = app.Show<SettingsViewModel>();

        Assert.Equal(3, vm.SupportItems.Count);
        Assert.Equal(osBacked ? Strings.SupportSecretStoreOs : Strings.SupportSecretStoreFallback, vm.SupportItems[0].Status);
        Assert.Equal(osBacked, vm.SupportItems[0].Supported);
        Assert.Equal(lockSupported ? Strings.SupportYes : Strings.SupportNo, vm.SupportItems[1].Status);
        Assert.Equal(clipboard switch { true => Strings.SupportYes, false => Strings.SupportNo, null => Strings.SupportUnknown },
            vm.SupportItems[2].Status);
    }

    [Fact]
    public void ByDefault_ClipboardSupportIsUnknown()
    {
        using var app = CreateApp();
        Assert.Equal(Strings.SupportUnknown, app.Show<SettingsViewModel>().SupportItems[2].Status);
    }
}
