using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Sanduq.App.Services;
using Sanduq.App.Services.Clipboard;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;
using Sanduq.Core;
using Sanduq.Core.Model;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>
/// Стыки третьей волны M3: главный экран ↔ синк, буфер, настройки и автоблокировка в одном контейнере.
/// </summary>
public sealed class WiringTests
{
    /// <summary>Главный экран с настоящим <see cref="SecureClipboard"/> поверх буфера в памяти.</summary>
    private static MainScreen WithRealClipboard(FakeClipboardBackend backend, FakeSessionLockMonitor? monitor = null) =>
        new(configure: s =>
        {
            s.AddSingleton<IClipboardBackend>(backend);
            s.AddSingleton<ISecureClipboard>(sp => sp.GetRequiredService<SecureClipboard>());
            if (monitor is not null) s.AddSingleton<ISessionLockMonitor>(monitor);
        });

    // ---------- a. одно сохранение через SyncEngine ----------

    [Fact]
    public async Task SaveAsync_GoesThroughSyncEngine_EditDuringUploadStaysDirty()
    {
        using var app = new TestApp();
        app.Account.SignedIn = true;
        var vault = Vault.Create(TestApp.GoodPassword, TestApp.FastKdf);
        app.Session.Open(vault);
        await app.Session.SaveAsync();
        var engine = app.Get<SyncEngine>();
        var drive = app.Account.Drive;

        // Загрузка в Drive «висит», пока не отпустим; в это время — правка и сохранение через сессию.
        var gate = new TaskCompletionSource();
        var gated = new GatedUploadRemote(drive, gate.Task);
        var gatedEngine = new SyncEngine(gated, app.Store, app.Time);
        Assert.NotSame(engine, gatedEngine);
        using var session = new VaultSession(gatedEngine);
        session.Open(Vault.Open((await app.Store.ReadVaultAsync(CancellationToken.None))!, TestApp.GoodPassword));

        var sync = gatedEngine.SyncAsync(session.Current!);
        await gated.UploadStarted;
        session.Current!.Data.Add(new VaultEntry { Title = "во время загрузки" });
        var save = session.SaveAsync();
        gate.SetResult();
        Assert.Equal(SyncStatus.Uploaded, (await sync).Status);
        await save;

        Assert.True((await app.Store.ReadStateAsync(CancellationToken.None)).Dirty);   // правка дойдёт следующим синком
    }

    [Fact]
    public void AppContainer_SessionUsesTheSingleSyncEngine()
    {
        using var app = new TestApp();
        var field = typeof(VaultSession).GetField("_engine",
            System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!;
        Assert.Same(app.Get<SyncEngine>(), field.GetValue(app.Session));
    }

    // ---------- b. кнопки главного экрана, строка статуса ----------

    [AvaloniaFact]
    public void MainScreen_OpenSettings_ShowsWindow_VaultStaysCurrent()
    {
        using var s = new MainScreen();
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        Dispatcher.UIThread.RunJobs();
        Assert.Same(s.Vm.StatusBar, s.Vm.StatusBarContent);
        var dialogs = (AvaloniaDialogService)s.App.Get<IDialogService>();

        s.Vm.OpenSettingsCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        Assert.IsType<SettingsViewModel>(dialogs.SettingsWindow!.DataContext);
        Assert.Same(s.Vm, s.App.Navigation.Current);          // хранилище остаётся на экране
        Assert.True(s.App.Get<ISyncService>().IsStarted);     // синк не останавливается в Настройках

        dialogs.SettingsWindow.Close();
        Dispatcher.UIThread.RunJobs();
        Assert.Null(dialogs.SettingsWindow);
        Assert.True(s.App.Session.IsUnlocked);
        window.Close();
    }

    [Fact]
    public void LockButton_GoesThroughVaultLocker()
    {
        using var s = new MainScreen();
        var locked = 0;
        s.App.Get<AutoLockService>().Locked += (_, _) => locked++;

        s.Vm.LockCommand.Execute(null);

        Assert.Equal(1, locked);
        Assert.IsType<UnlockViewModel>(s.App.Navigation.Current);
    }

    [AvaloniaFact]
    public void MainScreen_HasSettingsAndLockButtons_StatusBar_AndToastSlot()
    {
        using var s = new MainScreen();
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        Dispatcher.UIThread.RunJobs();
        var view = Assert.Single(window.GetVisualDescendants().OfType<VaultView>());
        var buttons = view.GetVisualDescendants().OfType<Button>().ToList();

        Assert.Contains(buttons, b => b.Name == "SettingsButton");
        Assert.Single(view.GetVisualDescendants().OfType<StatusBarView>());
        Assert.Contains(view.GetVisualDescendants().OfType<ContentControl>(), c => c.Name == "ToastSlot");

        buttons.Single(b => b.Name == "SettingsButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.IsType<SettingsWindow>(((AvaloniaDialogService)s.App.Get<IDialogService>()).SettingsWindow);
        window.Close();
    }

    // ---------- c. копирование → toast на главном экране ----------

    [AvaloniaFact]
    public async Task Copy_PutsSecretWithMarker_AndToastAppearsOnMainScreen()
    {
        var backend = new FakeClipboardBackend();
        using var s = WithRealClipboard(backend);
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        s.SelectEntry(s.GitHub);

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);
        Dispatcher.UIThread.RunJobs();

        Assert.Equal(MainScreen.SecretPassword, backend.Text);
        var toast = Assert.Single(window.GetVisualDescendants().OfType<ToastView>());
        Assert.True(toast.IsVisible);
        window.Close();
    }

    // ---------- f. слияние синком обновляет экран ----------

    [Fact]
    public async Task SyncMerge_RefreshesMainScreen_KeepingSelection()
    {
        using var s = new MainScreen();
        await s.Vm.StatusBar.Started;
        s.App.Account.SignedIn = true;
        await s.App.Session.SaveAsync();
        var sync = s.App.Get<ISyncService>();
        await sync.SyncNowAsync();
        var drive = s.App.Account.Drive;
        Assert.NotNull(drive.Json);

        s.SelectEntry(s.GitHub);
        s.Vm.SelectedFolder = null;
        using (var other = Vault.Open(drive.Json!, TestApp.GoodPassword))   // «другое устройство»
        {
            other.Data.Add(new VaultEntry { Title = "С телефона", FolderId = s.Personal });
            drive.WriteExternally(other.Save());
        }
        var before = s.Vm.AllEntriesCount;

        await sync.SyncNowAsync();

        Assert.Equal(SyncIndicator.Synced, sync.Snapshot.Indicator);
        Assert.Equal(before + 1, s.Vm.AllEntriesCount);
        Assert.Contains(s.Vm.Entries, e => e.Title == "С телефона");
        Assert.Equal(s.GitHub, s.Vm.SelectedEntry?.Id);
        Assert.Equal(s.GitHub, s.Vm.Details?.Id);
    }

    [Fact]
    public async Task SyncMerge_KeepsRenameInProgress()
    {
        using var s = new MainScreen();
        await s.Vm.StatusBar.Started;
        s.App.Account.SignedIn = true;
        await s.App.Session.SaveAsync();
        var sync = s.App.Get<ISyncService>();
        await sync.SyncNowAsync();
        var node = s.Node(s.Personal);
        s.Vm.BeginRenameCommand.Execute(node);
        node.EditName = "Личное 2";
        var drive = s.App.Account.Drive;
        using (var other = Vault.Open(drive.Json!, TestApp.GoodPassword))
        {
            other.Data.Add(new VaultEntry { Title = "С телефона" });
            drive.WriteExternally(other.Save());
        }

        await sync.SyncNowAsync();

        var rebuilt = s.Node(s.Personal);
        Assert.NotSame(node, rebuilt);
        Assert.True(rebuilt.IsEditing);
        Assert.Equal("Личное 2", rebuilt.EditName);
    }

    // ---------- g. блокировка любым путём ----------

    public enum LockPath { Button, Locker, SessionMonitor, IdleTimer }

    [Theory]
    [InlineData(LockPath.Button)]
    [InlineData(LockPath.Locker)]
    [InlineData(LockPath.SessionMonitor)]
    [InlineData(LockPath.IdleTimer)]
    public async Task Lock_AnyPath_ClearsOurClipboard_StopsSync_WipesScreen(LockPath path)
    {
        var backend = new FakeClipboardBackend();
        var monitor = new FakeSessionLockMonitor();
        using var s = WithRealClipboard(backend, monitor);
        await s.Vm.StatusBar.Started;
        var sync = s.App.Get<ISyncService>();
        Assert.True(sync.IsStarted);
        s.SelectEntry(s.GitHub);
        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);
        Assert.Equal(MainScreen.SecretPassword, backend.Text);

        switch (path)
        {
            case LockPath.Button: s.Vm.LockCommand.Execute(null); break;
            case LockPath.Locker: s.App.Get<IVaultLocker>().Lock(); break;
            case LockPath.SessionMonitor: monitor.RaiseLocked(); break;          // InlineUiDispatcher
            case LockPath.IdleTimer: s.App.Time.Advance(TimeSpan.FromMinutes(5)); break;
        }
        await Task.Yield();

        Assert.False(s.App.Session.IsUnlocked);
        Assert.True(s.Vault.IsLocked);
        Assert.Null(backend.Text);                    // наш секрет стёрт
        Assert.False(sync.IsStarted);
        Assert.Equal(SyncIndicator.Inactive, sync.Snapshot.Indicator);
        Assert.IsType<UnlockViewModel>(s.App.Navigation.Current);
        Assert.Null(s.Vm.Details);
        Assert.Empty(s.Vm.Entries);
        Assert.Empty(s.Vm.Folders);
    }

    [Fact]
    public async Task Lock_LeavesSomeoneElsesClipboardAlone()
    {
        var backend = new FakeClipboardBackend();
        using var s = WithRealClipboard(backend);
        s.SelectEntry(s.GitHub);
        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);
        backend.CopyFromElsewhere("скопировано в другом приложении");

        s.Vm.LockCommand.Execute(null);
        await Task.Yield();

        Assert.Equal("скопировано в другом приложении", backend.Text);
    }

    [AvaloniaFact]
    public async Task CtrlL_OnMainScreen_ClearsClipboard_AndStopsSync()
    {
        var backend = new FakeClipboardBackend();
        using var s = WithRealClipboard(backend);
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        await s.Vm.StatusBar.Started;
        s.SelectEntry(s.GitHub);
        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);

        window.KeyPressQwerty(PhysicalKey.L, RawInputModifiers.Control);
        Dispatcher.UIThread.RunJobs();

        Assert.False(s.App.Session.IsUnlocked);
        Assert.Null(backend.Text);
        Assert.False(s.App.Get<ISyncService>().IsStarted);
        Assert.Single(window.GetVisualDescendants().OfType<UnlockView>());
        window.Close();
    }

    // ---------- h. DI: без циклов и двойных регистраций ----------

    private static IServiceCollection RealRegistrations()
    {
        var services = new ServiceCollection();
        services.AddSanduqPlatform();
        services.AddSanduqApp();
        return services;
    }

    [Fact]
    public void RealContainer_HasNoDoubleRegistrations()
    {
        var doubles = RealRegistrations()
            .GroupBy(d => d.ServiceType)
            .Where(g => g.Count() > 1)
            .Select(g => g.Key.FullName)
            .ToList();
        Assert.Empty(doubles);
    }

    [AvaloniaFact]
    public void RealContainer_ResolvesAllRootViewModels_WithoutCycles()
    {
        using var dir = new TempDir();
        var paths = new TestPaths(Path.Combine(dir.Path, "data"), Path.Combine(dir.Path, "config"));
        Directory.CreateDirectory(paths.DataDir);
        Directory.CreateDirectory(paths.ConfigDir);
        var services = RealRegistrations();
        // Настоящие регистрации; подменена только платформа (без каталогов пользователя, Keychain и D-Bus).
        services.Replace(ServiceDescriptor.Singleton(new PlatformServices
        {
            Paths = paths,
            Files = new PrivateFileSystem(useUnixModes: false),
            SecretStore = new InMemorySecretStore(),
            SessionLockMonitor = new FakeSessionLockMonitor(),
            ClipboardMarker = ClipboardSecretMarker.Kde,
        }));
        using var provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateOnBuild = true, ValidateScopes = true });

        Assert.NotNull(provider.GetRequiredService<MainWindowViewModel>());
        foreach (var type in new[]
                 {
                     typeof(WelcomeViewModel), typeof(CreateVaultViewModel), typeof(UnlockViewModel), typeof(VaultViewModel),
                     typeof(SettingsViewModel), typeof(OpenRemoteViewModel), typeof(StatusBarViewModel),
                 })
            Assert.NotNull(provider.GetRequiredService(type));

        // Одна реализация на интерфейс — общая для всех потребителей.
        Assert.Same(provider.GetRequiredService<ISettingsService>(), provider.GetRequiredService<IClipboardClearSettings>());
        Assert.Same(provider.GetRequiredService<AutoLockService>(), provider.GetRequiredService<IVaultLocker>());
        Assert.Same(provider.GetRequiredService<SecureClipboard>(), provider.GetRequiredService<ISecureClipboard>());
        Assert.IsType<GoogleAccount>(provider.GetRequiredService<IGoogleAccount>());
        Assert.Equal(new SecureClipboardSupport(ClipboardSecretMarker.Kde, true), provider.GetRequiredService<SecureClipboard>().Support);
    }
}

/// <summary>Drive, у которого загрузка ждёт сигнала (правка «во время загрузки»).</summary>
internal sealed class GatedUploadRemote(IRemoteVaultStorage inner, Task gate) : IRemoteVaultStorage
{
    private readonly TaskCompletionSource _started = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public Task UploadStarted => _started.Task;

    public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct) => inner.GetInfoAsync(ct);
    public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct) => inner.DownloadAsync(ct);

    public async Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
    {
        _started.TrySetResult();
        await gate;
        return await inner.UploadAsync(json, existing, ct);
    }

    public Task<IReadOnlyList<RemoteFileInfo>> ListDuplicatesAsync(CancellationToken ct) => inner.ListDuplicatesAsync(ct);
    public Task<string> DownloadDuplicateAsync(string fileId, CancellationToken ct) => inner.DownloadDuplicateAsync(fileId, ct);
    public Task DeleteDuplicateAsync(string fileId, CancellationToken ct) => inner.DeleteDuplicateAsync(fileId, ct);
}
