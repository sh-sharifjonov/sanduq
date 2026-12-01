namespace Sanduq.Platform;

/// <summary>
/// Общий для всех ОС таймер бездействия (ARCHITECTURE.md §2.2, SECURITY.md §4): хранилище блокируется,
/// если в окне приложения не было ввода дольше <see cref="Timeout"/>. Системный idle не используется
/// (на Wayland его нет). Не зависит от UI-фреймворка: окно сообщает о вводе и фокусе.
/// <list type="bullet">
/// <item><see cref="ReportActivity"/> — ввод в окне (клавиатура, мышь, касание); пока окно без фокуса,
///   игнорируется (движение мыши над фоновым окном — не работа с приложением);</item>
/// <item><see cref="SetFocused"/> — окно получило/потеряло фокус. Получение фокуса — активность;
///   потеря фокуса отсчёт не сбрасывает: без фокуса нет ввода, и через <see cref="Timeout"/> после
///   последнего ввода срабатывает <see cref="IdleTimeout"/>.</item>
/// </list>
/// Жизненный цикл: <see cref="Start"/> после разблокировки, <see cref="Stop"/> при блокировке.
/// <see cref="IdleTimeout"/> срабатывает один раз и останавливает таймер; приходит из потока таймера —
/// подписчик сам переходит в UI-поток. Потокобезопасен.
/// </summary>
public sealed class IdleLockTimer : IDisposable
{
    /// <summary>Значение по умолчанию и пределы настройки (SECURITY.md §4: 5 мин, 1–60).</summary>
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromMinutes(5);
    public static readonly TimeSpan MinTimeout = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan MaxTimeout = TimeSpan.FromMinutes(60);

    private readonly TimeProvider _time;
    private readonly object _gate = new();
    private ITimer? _timer;
    private TimeSpan _timeout;
    private long _lastActivity;
    private bool _running;
    private bool _focused;
    private bool _disposed;

    /// <param name="timeout">Порог из настроек, <see cref="MinTimeout"/>…<see cref="MaxTimeout"/>.</param>
    /// <param name="timeProvider">Источник времени; по умолчанию <see cref="TimeProvider.System"/>.</param>
    /// <param name="focused">Есть ли у окна фокус в момент создания.</param>
    public IdleLockTimer(TimeSpan timeout, TimeProvider? timeProvider = null, bool focused = true)
    {
        Validate(timeout);
        _timeout = timeout;
        _time = timeProvider ?? TimeProvider.System;
        _focused = focused;
    }

    /// <summary>Хранилище стало «простаивающим» — его нужно заблокировать.</summary>
    public event EventHandler? IdleTimeout;

    /// <summary>
    /// Порог бездействия. Изменение на ходу отсчитывается от последней активности: уменьшение ниже уже
    /// прошедшего времени срабатывает сразу.
    /// </summary>
    public TimeSpan Timeout
    {
        get { lock (_gate) return _timeout; }
        set
        {
            Validate(value);
            bool fire;
            lock (_gate)
            {
                _timeout = value;
                fire = _running && CheckElapsed();
            }
            if (fire) Raise();
        }
    }

    public bool IsRunning { get { lock (_gate) return _running; } }

    /// <summary>Сколько осталось до <see cref="IdleTimeout"/>; <c>null</c> — отсчёт не идёт.</summary>
    public TimeSpan? Remaining
    {
        get
        {
            lock (_gate)
            {
                if (!_running) return null;
                var left = _timeout - _time.GetElapsedTime(_lastActivity);
                return left < TimeSpan.Zero ? TimeSpan.Zero : left;
            }
        }
    }

    public bool IsFocused { get { lock (_gate) return _focused; } }

    /// <summary>Начать отсчёт (после разблокировки). Отсчёт идёт от текущего момента.</summary>
    public void Start()
    {
        lock (_gate)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            _running = true;
            _lastActivity = _time.GetTimestamp();
            Schedule(_timeout);
        }
    }

    /// <summary>Остановить (хранилище заблокировано вручную или по другой причине).</summary>
    public void Stop()
    {
        lock (_gate)
        {
            _running = false;
            _timer?.Change(System.Threading.Timeout.InfiniteTimeSpan, System.Threading.Timeout.InfiniteTimeSpan);
        }
    }

    /// <summary>Был ввод в окне. Дёшево — можно вызывать на каждое событие ввода.</summary>
    public void ReportActivity()
    {
        lock (_gate)
        {
            if (_running && _focused) _lastActivity = _time.GetTimestamp();
        }
    }

    /// <summary>Окно получило (<c>true</c>) или потеряло (<c>false</c>) фокус.</summary>
    public void SetFocused(bool focused)
    {
        lock (_gate)
        {
            _focused = focused;
            if (focused && _running) _lastActivity = _time.GetTimestamp();
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            _running = false;
            _timer?.Dispose();
            _timer = null;
        }
    }

    private void OnTimer(object? _)
    {
        bool fire;
        lock (_gate) fire = _running && CheckElapsed();
        if (fire) Raise();
    }

    /// <summary>
    /// Под <see cref="_gate"/>: порог прошёл → остановиться и вернуть <c>true</c>; иначе перепланировать
    /// таймер на остаток (активность лишь сдвигает отметку времени, таймер не пересоздаётся на каждый ввод).
    /// </summary>
    private bool CheckElapsed()
    {
        var idle = _time.GetElapsedTime(_lastActivity);
        if (idle >= _timeout)
        {
            _running = false;
            _timer?.Change(System.Threading.Timeout.InfiniteTimeSpan, System.Threading.Timeout.InfiniteTimeSpan);
            return true;
        }
        Schedule(_timeout - idle);
        return false;
    }

    private void Schedule(TimeSpan due)
    {
        if (_disposed) return;
        _timer ??= _time.CreateTimer(OnTimer, null, System.Threading.Timeout.InfiniteTimeSpan,
            System.Threading.Timeout.InfiniteTimeSpan);
        _timer.Change(due, System.Threading.Timeout.InfiniteTimeSpan);
    }

    private void Raise() => IdleTimeout?.Invoke(this, EventArgs.Empty);

    private static void Validate(TimeSpan timeout)
    {
        if (timeout < MinTimeout || timeout > MaxTimeout)
            throw new ArgumentOutOfRangeException(nameof(timeout), timeout,
                $"Idle timeout must be between {MinTimeout.TotalMinutes} and {MaxTimeout.TotalMinutes} minutes.");
    }
}
