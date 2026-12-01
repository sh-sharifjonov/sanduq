namespace Sanduq.App.Services;

/// <summary>Сколько осталось до автоблокировки по бездействию (для строки статуса).</summary>
public interface IIdleCountdown
{
    /// <summary>Остаток; <c>null</c> — отсчёт не идёт (хранилище закрыто).</summary>
    TimeSpan? IdleRemaining { get; }
}
