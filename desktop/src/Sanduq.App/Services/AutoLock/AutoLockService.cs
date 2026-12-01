using System.ComponentModel;
using Sanduq.App.ViewModels;
using Sanduq.Platform;

namespace Sanduq.App.Services;

/// <summary>
/// Автоблокировка (SECURITY.md §4, ARCHITECTURE.md §2.2): общий <see cref="IdleLockTimer"/> (ввод и фокус окна —
/// <see cref="ReportActivity"/> / <see cref="SetWindowFocused"/>, подключает <c>AutoLockWindowBinding</c>) и
/// <see cref="ISessionLockMonitor.Locked"/>. Оба события приходят из фоновых потоков и переводятся в UI-поток
/// через <see cref="IUiDispatcher"/>.
/// <para>Таймер запускается, когда после смены экрана хранилище открыто, и останавливается, когда закрыто;
/// порог берётся из <see cref="ISettingsService"/> и меняется на ходу.</para>
/// </summary>
public sealed class AutoLockService : IVaultLocker, IIdleCountdown, IDisposable
{
    private readonly IVaultSession _session;
    private readonly INavigationService _navigation;
    private readonly ISessionLockMonitor _monitor;
    private readonly ISettingsService _settings;
    private readonly IUiDispatcher _ui;
    private readonly IdleLockTimer _timer;

    public AutoLockService(
        IVaultSession session,
        INavigationService navigation,
        ISessionLockMonitor monitor,
        ISettingsService settings,
        IUiDispatcher ui,
        TimeProvider time)
    {
        _session = session;
        _navigation = navigation;
        _monitor = monitor;
        _settings = settings;
        _ui = ui;
        _timer = new IdleLockTimer(settings.Current.IdleLockTimeout, time);

        _timer.IdleTimeout += OnBackgroundLockRequest;
        _monitor.Locked += OnBackgroundLockRequest;
        _navigation.PropertyChanged += OnNavigationChanged;
        _settings.Changed += OnSettingsChanged;
        SyncTimer();
    }

    public event EventHandler? Locked;

    /// <inheritdoc />
    public TimeSpan? IdleRemaining => _timer.Remaining;

    /// <summary>Идёт ли отсчёт бездействия (хранилище открыто).</summary>
    public bool IsIdleTimerRunning => _timer.IsRunning;

    /// <summary>Текущий порог бездействия.</summary>
    public TimeSpan IdleTimeout => _timer.Timeout;

    /// <summary>Ввод в окне (клавиатура, мышь, колесо, текст).</summary>
    public void ReportActivity() => _timer.ReportActivity();

    /// <summary>Окно получило / потеряло фокус.</summary>
    public void SetWindowFocused(bool focused) => _timer.SetFocused(focused);

    public void Lock()
    {
        _timer.Stop();
        if (!_session.IsUnlocked) return;   // Welcome / создание / разблокировка — блокировать нечего
        _session.Lock();
        Locked?.Invoke(this, EventArgs.Empty);
        _navigation.NavigateTo<UnlockViewModel>();
    }

    public void Dispose()
    {
        _timer.IdleTimeout -= OnBackgroundLockRequest;
        _monitor.Locked -= OnBackgroundLockRequest;
        _navigation.PropertyChanged -= OnNavigationChanged;
        _settings.Changed -= OnSettingsChanged;
        _timer.Dispose();
    }

    // Поток таймера / D-Bus / SystemEvents / run loop macOS → UI-поток.
    private void OnBackgroundLockRequest(object? sender, EventArgs e) => _ui.Post(Lock);

    private void OnNavigationChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(INavigationService.Current)) SyncTimer();
    }

    private void OnSettingsChanged(object? sender, AppSettings settings) => _timer.Timeout = settings.IdleLockTimeout;

    private void SyncTimer()
    {
        if (_session.IsUnlocked)
        {
            if (!_timer.IsRunning) _timer.Start();
        }
        else if (_timer.IsRunning)
        {
            _timer.Stop();
        }
    }
}
