using System.Runtime.Versioning;
using Microsoft.Win32;

namespace Sanduq.Platform.SessionLock;

/// <summary>
/// Windows: <see cref="SystemEvents.SessionSwitch"/> (блокировка, выход, отключение консоли / RDP —
/// в том числе быстрое переключение пользователей) и <see cref="SystemEvents.PowerModeChanged"/>
/// (<see cref="PowerModes.Suspend"/>). <c>SystemEvents</c> сам создаёт скрытое окно и поток сообщений.
/// <see cref="Locked"/> приходит из потока <c>SystemEvents</c> — подписчик сам переходит в UI-поток.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsSessionLockMonitor : ISessionLockMonitor, IDisposable
{
    private int _disposed;

    public WindowsSessionLockMonitor()
    {
        SystemEvents.SessionSwitch += OnSessionSwitch;
        SystemEvents.PowerModeChanged += OnPowerModeChanged;
    }

    public event EventHandler? Locked;

    public bool IsSupported => true;

    /// <summary>Причины переключения сессии, после которых хранилище блокируется.</summary>
    internal static bool ShouldLock(SessionSwitchReason reason) => reason is
        SessionSwitchReason.SessionLock or SessionSwitchReason.SessionLogoff or
        SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect;

    /// <summary>Переход в сон; пробуждение и смена питания — нет.</summary>
    internal static bool ShouldLock(PowerModes mode) => mode == PowerModes.Suspend;

    private void OnSessionSwitch(object? sender, SessionSwitchEventArgs e)
    {
        if (ShouldLock(e.Reason)) Raise();
    }

    private void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (ShouldLock(e.Mode)) Raise();
    }

    private void Raise()
    {
        if (Volatile.Read(ref _disposed) == 0) Locked?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>Отписаться: события <c>SystemEvents</c> статические, без этого монитор не освободится.</summary>
    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        SystemEvents.SessionSwitch -= OnSessionSwitch;
        SystemEvents.PowerModeChanged -= OnPowerModeChanged;
    }
}
