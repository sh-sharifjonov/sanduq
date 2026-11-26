using Microsoft.Extensions.Time.Testing;

namespace Sanduq.Platform.Tests;

public class IdleLockTimerTests
{
    private static readonly TimeSpan Five = TimeSpan.FromMinutes(5);

    private sealed class Harness : IDisposable
    {
        public FakeTimeProvider Time { get; } = new();
        public IdleLockTimer Timer { get; }
        public int Fired;

        public Harness(TimeSpan? timeout = null, bool focused = true)
        {
            Timer = new IdleLockTimer(timeout ?? Five, Time, focused);
            Timer.IdleTimeout += (_, _) => Fired++;
        }

        public void Advance(double minutes) => Time.Advance(TimeSpan.FromMinutes(minutes));

        public void Dispose() => Timer.Dispose();
    }

    [Fact]
    public void Fires_once_after_timeout_without_input_and_stops()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Advance(4.9);
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);
        Assert.False(h.Timer.IsRunning);
        h.Advance(60);
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Does_not_run_before_Start()
    {
        using var h = new Harness();
        h.Timer.ReportActivity();
        h.Advance(60);
        Assert.Equal(0, h.Fired);
        Assert.False(h.Timer.IsRunning);
    }

    [Fact]
    public void Input_postpones_timeout_from_last_activity()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Advance(4);
        h.Timer.ReportActivity();
        h.Advance(4);
        h.Timer.ReportActivity();
        h.Advance(4.9);
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Focus_loss_does_not_reset_countdown()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Advance(3);
        h.Timer.ReportActivity();
        h.Advance(1);
        h.Timer.SetFocused(false);
        Assert.False(h.Timer.IsFocused);
        h.Advance(3.9);   // 4.9 мин с последнего ввода
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Input_events_while_unfocused_are_ignored()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Timer.SetFocused(false);
        for (int i = 0; i < 10; i++)
        {
            h.Advance(0.5);
            h.Timer.ReportActivity();   // например, мышь над фоновым окном
        }
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Focus_gain_counts_as_activity()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Timer.SetFocused(false);
        h.Advance(4);
        h.Timer.SetFocused(true);
        h.Advance(4.9);
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Created_unfocused_ignores_input_until_focused()
    {
        using var h = new Harness(focused: false);
        Assert.False(h.Timer.IsFocused);
        h.Timer.Start();
        h.Advance(4);
        h.Timer.ReportActivity();
        h.Advance(1);
        Assert.Equal(1, h.Fired);
    }

    [Fact]
    public void Stop_cancels_and_Start_restarts_from_now()
    {
        using var h = new Harness();
        h.Timer.Start();
        h.Advance(4);
        h.Timer.Stop();
        Assert.False(h.Timer.IsRunning);
        h.Advance(60);
        Assert.Equal(0, h.Fired);

        h.Timer.Start();
        h.Advance(4.9);
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);

        h.Timer.Start();   // после срабатывания — новый цикл (следующая разблокировка)
        h.Advance(5);
        Assert.Equal(2, h.Fired);
    }

    [Fact]
    public void Changing_timeout_counts_from_last_activity()
    {
        using var h = new Harness(TimeSpan.FromMinutes(10));
        h.Timer.Start();
        h.Advance(3);
        h.Timer.Timeout = Five;   // осталось 2 мин
        h.Advance(1.9);
        Assert.Equal(0, h.Fired);
        h.Advance(0.1);
        Assert.Equal(1, h.Fired);

        h.Timer.Start();
        h.Advance(2);
        h.Timer.Timeout = TimeSpan.FromMinutes(20);   // увеличение продлевает
        h.Advance(17.9);
        Assert.Equal(1, h.Fired);
        h.Advance(0.1);
        Assert.Equal(2, h.Fired);
    }

    [Fact]
    public void Lowering_timeout_below_elapsed_fires_immediately()
    {
        using var h = new Harness(TimeSpan.FromMinutes(10));
        h.Timer.Start();
        h.Advance(6);
        h.Timer.Timeout = Five;
        Assert.Equal(1, h.Fired);
        Assert.False(h.Timer.IsRunning);
    }

    [Fact]
    public void Changing_timeout_while_stopped_applies_on_next_start()
    {
        using var h = new Harness();
        h.Timer.Timeout = TimeSpan.FromMinutes(1);
        Assert.Equal(TimeSpan.FromMinutes(1), h.Timer.Timeout);
        Assert.Equal(0, h.Fired);
        h.Timer.Start();
        h.Advance(1);
        Assert.Equal(1, h.Fired);
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(0.5)]
    [InlineData(61.0)]
    [InlineData(-1.0)]
    public void Timeout_outside_settings_range_is_rejected(double minutes)
    {
        var value = TimeSpan.FromMinutes(minutes);
        Assert.Throws<ArgumentOutOfRangeException>(() => new IdleLockTimer(value, new FakeTimeProvider()));
        using var timer = new IdleLockTimer(Five, new FakeTimeProvider());
        Assert.Throws<ArgumentOutOfRangeException>(() => timer.Timeout = value);
        Assert.Equal(Five, timer.Timeout);
    }

    [Fact]
    public void Settings_range_matches_security_doc()
    {
        Assert.Equal(TimeSpan.FromMinutes(5), IdleLockTimer.DefaultTimeout);
        Assert.Equal(TimeSpan.FromMinutes(1), IdleLockTimer.MinTimeout);
        Assert.Equal(TimeSpan.FromMinutes(60), IdleLockTimer.MaxTimeout);
    }

    [Fact]
    public void Dispose_stops_and_Start_after_dispose_throws()
    {
        var h = new Harness();
        h.Timer.Start();
        h.Dispose();
        h.Advance(60);
        Assert.Equal(0, h.Fired);
        h.Timer.Dispose();   // повторно — без ошибок
        Assert.Throws<ObjectDisposedException>(() => h.Timer.Start());
        h.Timer.ReportActivity();
        h.Timer.SetFocused(true);
    }

    [Fact]
    public async Task Works_with_system_time_provider()
    {
        // Минимальный порог — 1 мин, поэтому проверяем только запуск/остановку на реальном таймере.
        using var timer = new IdleLockTimer(IdleLockTimer.MinTimeout);
        timer.Start();
        timer.ReportActivity();
        await Task.Delay(10);
        Assert.True(timer.IsRunning);
        timer.Stop();
        Assert.False(timer.IsRunning);
    }
}
