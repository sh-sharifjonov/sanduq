using Avalonia.Input;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

public sealed class AutoLockServiceTests
{
    /// <summary>Диалоги без окон: помнит, открыты ли настройки (окно в этих тестах не создаётся).</summary>
    private sealed class RecordingDialogs : IDialogService
    {
        public bool SettingsOpen { get; private set; }
        public void ShowEntryEditor(EntryEditorViewModel editor) { }
        public void CloseEntryEditor() { }
        public void ShowGenerator(PasswordGeneratorViewModel generator) { }
        public void CloseGenerator() { }
        public void ShowSettings() => SettingsOpen = true;
        public void CloseSettings() => SettingsOpen = false;
    }

    private sealed class Harness : IDisposable
    {
        public FakeTimeProvider Time { get; } = new();
        public FakeSessionLockMonitor Monitor { get; } = new();
        public QueueDispatcher Ui { get; } = new();
        public TestApp App { get; }

        public RecordingDialogs Dialogs { get; } = new();

        public Harness()
        {
            App = new TestApp(configure: s =>
            {
                s.AddSingleton<IDialogService>(Dialogs);
                s.AddSingleton<TimeProvider>(Time);
                s.AddSingleton<ISessionLockMonitor>(Monitor);
                s.AddSingleton<IUiDispatcher>(Ui);
            });
        }

        public AutoLockService AutoLock => App.Get<AutoLockService>();

        /// <summary>Как после экрана разблокировки: хранилище открыто, показан главный экран.</summary>
        public async Task<Vault> UnlockAsync()
        {
            _ = AutoLock;   // создаётся вместе с окном
            await App.SeedVaultAsync();
            var json = await App.Store.ReadVaultAsync(CancellationToken.None);
            var vault = Vault.Open(json!, TestApp.GoodPassword);
            App.Session.Open(vault);
            App.Show<VaultViewModel>();
            return vault;
        }

        public void Dispose() => App.Dispose();
    }

    [Fact]
    public async Task Unlock_StartsTimer_LockedScreens_DoNot()
    {
        using var h = new Harness();
        h.App.Show<WelcomeViewModel>();
        Assert.False(h.AutoLock.IsIdleTimerRunning);

        await h.UnlockAsync();

        Assert.True(h.AutoLock.IsIdleTimerRunning);
        Assert.Equal(TimeSpan.FromMinutes(5), h.AutoLock.IdleTimeout);
    }

    [Fact]
    public async Task Idle_LocksVault_OnUiThread_AndShowsUnlock()
    {
        using var h = new Harness();
        var vault = await h.UnlockAsync();
        var locked = 0;
        h.AutoLock.Locked += (_, _) => locked++;

        h.Time.Advance(TimeSpan.FromMinutes(5) - TimeSpan.FromSeconds(1));
        // В очереди UI — только тики строки статуса синка на главном экране; блокировки среди них нет.
        h.Ui.RunAll();
        Assert.True(h.App.Session.IsUnlocked);
        h.Time.Advance(TimeSpan.FromSeconds(1));

        // Таймер сработал в «своём» потоке — блокировка только после перехода в UI-поток.
        Assert.True(h.Ui.Pending >= 1);
        Assert.True(h.App.Session.IsUnlocked);
        h.Ui.RunAll();

        Assert.False(h.App.Session.IsUnlocked);
        Assert.True(vault.IsLocked);
        Assert.IsType<UnlockViewModel>(h.App.Navigation.Current);
        Assert.Equal(1, locked);
        Assert.False(h.AutoLock.IsIdleTimerRunning);
    }

    [Fact]
    public async Task Activity_PostponesLock()
    {
        using var h = new Harness();
        await h.UnlockAsync();

        h.Time.Advance(TimeSpan.FromMinutes(4));
        h.AutoLock.ReportActivity();
        h.Time.Advance(TimeSpan.FromMinutes(4));
        h.Ui.RunAll();
        Assert.True(h.App.Session.IsUnlocked);

        h.Time.Advance(TimeSpan.FromMinutes(1));
        h.Ui.RunAll();
        Assert.False(h.App.Session.IsUnlocked);
    }

    [Fact]
    public async Task UnfocusedWindow_InputIgnored_LocksAfterTimeout()
    {
        using var h = new Harness();
        await h.UnlockAsync();

        h.AutoLock.SetWindowFocused(false);
        h.Time.Advance(TimeSpan.FromMinutes(3));
        h.AutoLock.ReportActivity();   // мышь над фоновым окном
        h.Time.Advance(TimeSpan.FromMinutes(2));
        h.Ui.RunAll();

        Assert.False(h.App.Session.IsUnlocked);
    }

    [Fact]
    public async Task SessionLockMonitor_FromBackgroundThread_Locks()
    {
        using var h = new Harness();
        var vault = await h.UnlockAsync();

        await Task.Run(h.Monitor.RaiseLocked);
        Assert.True(h.App.Session.IsUnlocked);   // ещё не в UI-потоке
        h.Ui.RunAll();

        Assert.True(vault.IsLocked);
        Assert.IsType<UnlockViewModel>(h.App.Navigation.Current);
    }

    [Fact]
    public void SessionLockMonitor_WhileLocked_DoesNothing()
    {
        using var h = new Harness();
        h.App.Show<WelcomeViewModel>();
        var locked = 0;
        h.AutoLock.Locked += (_, _) => locked++;

        h.Monitor.RaiseLocked();
        h.Ui.RunAll();

        Assert.IsType<WelcomeViewModel>(h.App.Navigation.Current);
        Assert.Equal(0, locked);
    }

    [Fact]
    public async Task Lock_ClearsScreenState()
    {
        using var h = new Harness();
        await h.UnlockAsync();
        var vault = Assert.IsType<VaultViewModel>(h.App.Navigation.Current);
        vault.OpenSettingsCommand.Execute(null);
        Assert.True(h.Dialogs.SettingsOpen);

        h.AutoLock.Lock();

        Assert.False(h.Dialogs.SettingsOpen);   // окно настроек закрывается (оно же стирает пароли)
        Assert.IsType<UnlockViewModel>(h.App.Navigation.Current);
    }

    [Fact]
    public async Task RelockAfterUnlock_RestartsTimer()
    {
        using var h = new Harness();
        await h.UnlockAsync();
        h.AutoLock.Lock();
        Assert.False(h.AutoLock.IsIdleTimerRunning);

        await h.UnlockAsync();
        Assert.True(h.AutoLock.IsIdleTimerRunning);
        h.Time.Advance(TimeSpan.FromMinutes(5));
        h.Ui.RunAll();
        Assert.False(h.App.Session.IsUnlocked);
    }

    [Fact]
    public async Task SettingsChange_UpdatesTimeoutOnTheFly()
    {
        using var h = new Harness();
        await h.UnlockAsync();
        h.Time.Advance(TimeSpan.FromMinutes(2));

        await h.App.Get<ISettingsService>().SaveAsync(new AppSettings { IdleLockMinutes = 1 });

        Assert.Equal(TimeSpan.FromMinutes(1), h.AutoLock.IdleTimeout);
        h.Ui.RunAll();   // 2 мин уже прошло > 1 мин — сразу
        Assert.False(h.App.Session.IsUnlocked);
    }

    [Fact]
    public async Task SavedTimeout_UsedAtStart()
    {
        using var h = new Harness();
        await JsonSettingsService.ForPaths(h.App.Paths, new PrivateFileSystem(false))
            .SaveAsync(new AppSettings { IdleLockMinutes = 30 });

        Assert.Equal(TimeSpan.FromMinutes(30), h.AutoLock.IdleTimeout);
    }

    [Fact]
    public void VaultLocker_IsTheAutoLockService()
    {
        using var h = new Harness();
        Assert.Same(h.AutoLock, h.App.Get<IVaultLocker>());
    }

    // --- Горячая клавиша ---

    [Theory]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Control, true)]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Meta, false)]
    [InlineData(CommandModifierKey.Meta, KeyModifiers.Meta, true)]
    [InlineData(CommandModifierKey.Meta, KeyModifiers.Control, false)]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Control | KeyModifiers.Shift, false)]
    [InlineData(CommandModifierKey.Control, KeyModifiers.None, false)]
    public void LockShortcut_UsesPlatformModifier(CommandModifierKey platform, KeyModifiers pressed, bool expected)
    {
        var shortcuts = new KeyboardShortcuts(platform);
        Assert.Equal(expected, shortcuts.IsLock(Key.L, pressed));
        Assert.False(shortcuts.IsLock(Key.K, pressed));
        Assert.Equal(Key.L, shortcuts.LockGesture.Key);
    }
}
