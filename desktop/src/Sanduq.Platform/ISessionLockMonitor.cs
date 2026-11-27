namespace Sanduq.Platform;

/// <summary>
/// Блокировка экрана / сон ОС → автоблокировка хранилища (SECURITY.md §4). Реализации — M3.
/// <see cref="IsSupported"/> == false показывается в Настройках → Безопасность.
/// </summary>
public interface ISessionLockMonitor
{
    event EventHandler? Locked;
    bool IsSupported { get; }
}

/// <summary>Монитор, который ничего не умеет (до M3 и на ОС без поддержки) — честно сообщает об этом.</summary>
public sealed class UnsupportedSessionLockMonitor : ISessionLockMonitor
{
    public event EventHandler? Locked { add { } remove { } }
    public bool IsSupported => false;
}
