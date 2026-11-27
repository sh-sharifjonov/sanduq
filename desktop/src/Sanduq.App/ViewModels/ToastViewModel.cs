using CommunityToolkit.Mvvm.ComponentModel;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Toast снизу окна (UI.md §2, «Копирование»): сообщение, «очистится через N с» и полоса обратного отсчёта.
/// Один на окно (singleton); методы можно вызывать из любого потока — изменения уходят через
/// <c>post</c> (в приложении — UI-поток Avalonia).
/// </summary>
public sealed partial class ToastViewModel : ViewModelBase, IDisposable
{
    /// <summary>Шаг обновления полосы.</summary>
    public static readonly TimeSpan TickInterval = TimeSpan.FromMilliseconds(100);

    /// <summary>Сколько висит сообщение без обратного отсчёта (ошибка копирования).</summary>
    public static readonly TimeSpan MessageDuration = TimeSpan.FromSeconds(3);

    private readonly TimeProvider _time;
    private readonly Action<Action> _post;
    private ITimer? _timer;
    private long _generation;
    private DateTimeOffset _deadline;
    private TimeSpan _duration;
    private string? _countdownFormat;

    public ToastViewModel(TimeProvider time, Action<Action> post)
    {
        _time = time ?? throw new ArgumentNullException(nameof(time));
        _post = post ?? throw new ArgumentNullException(nameof(post));
    }

    [ObservableProperty] private bool _isVisible;
    [ObservableProperty] private string _message = "";

    /// <summary>«очистится через 30 с»; <c>null</c> — без отсчёта.</summary>
    [ObservableProperty] private string? _detail;

    /// <summary>Оставшаяся доля: 1 → 0.</summary>
    [ObservableProperty] private double _progress;

    [ObservableProperty] private bool _hasCountdown;

    /// <summary>Целые секунды до конца, округление вверх (30, 29, …, 1).</summary>
    [ObservableProperty] private int _secondsLeft;

    /// <summary>
    /// Показать <paramref name="message"/> с обратным отсчётом <paramref name="duration"/>;
    /// <paramref name="countdownFormat"/> — строка с <c>{0}</c> для секунд. Новый toast заменяет прежний.
    /// </summary>
    public void ShowCountdown(string message, string countdownFormat, TimeSpan duration)
    {
        ArgumentNullException.ThrowIfNull(message);
        ArgumentNullException.ThrowIfNull(countdownFormat);
        if (duration <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(duration));
        _post(() => Start(message, countdownFormat, duration));
    }

    /// <summary>Короткое сообщение без отсчёта (скрывается через <see cref="MessageDuration"/>).</summary>
    public void ShowMessage(string message)
    {
        ArgumentNullException.ThrowIfNull(message);
        _post(() => Start(message, null, MessageDuration));
    }

    public void Hide() => _post(Stop);

    public void Dispose() => Stop();

    private void Start(string message, string? countdownFormat, TimeSpan duration)
    {
        _timer?.Dispose();
        var generation = ++_generation;
        _duration = duration;
        _deadline = _time.GetUtcNow() + duration;
        _countdownFormat = countdownFormat;
        Message = message;
        HasCountdown = countdownFormat is not null;
        Update();
        IsVisible = true;
        _timer = _time.CreateTimer(_ => _post(() => Tick(generation)), null, TickInterval, TickInterval);
    }

    private void Tick(long generation)
    {
        if (generation != _generation) return;   // тик прежнего toast, уже в очереди
        if (!Update()) Stop();
    }

    /// <returns><c>false</c> — время вышло.</returns>
    private bool Update()
    {
        var left = _deadline - _time.GetUtcNow();
        if (left <= TimeSpan.Zero) return false;
        Progress = Math.Clamp(left / _duration, 0, 1);
        SecondsLeft = (int)Math.Ceiling(left.TotalSeconds);
        Detail = _countdownFormat is null ? null : string.Format(_countdownFormat, SecondsLeft);
        return true;
    }

    private void Stop()
    {
        _generation++;
        _timer?.Dispose();
        _timer = null;
        IsVisible = false;
        Progress = 0;
        SecondsLeft = 0;
    }
}
