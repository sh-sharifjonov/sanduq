using Microsoft.Extensions.Time.Testing;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Tests;

public sealed class ToastViewModelTests
{
    private readonly FakeTimeProvider _time = new();

    private ToastViewModel Create() => new(_time, a => a());

    [Fact]
    public void Countdown_shows_seconds_and_progress_then_hides()
    {
        using var toast = Create();
        toast.ShowCountdown("Пароль скопирован", "очистится через {0} с", TimeSpan.FromSeconds(30));

        Assert.True(toast.IsVisible);
        Assert.True(toast.HasCountdown);
        Assert.Equal("Пароль скопирован", toast.Message);
        Assert.Equal("очистится через 30 с", toast.Detail);
        Assert.Equal(1.0, toast.Progress, 3);

        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(20, toast.SecondsLeft);
        Assert.Equal("очистится через 20 с", toast.Detail);
        Assert.Equal(2.0 / 3, toast.Progress, 2);

        _time.Advance(TimeSpan.FromMilliseconds(19_500));
        Assert.True(toast.IsVisible);
        Assert.Equal(1, toast.SecondsLeft);   // округление вверх

        _time.Advance(TimeSpan.FromMilliseconds(500));
        Assert.False(toast.IsVisible);
        Assert.Equal(0, toast.Progress);
    }

    [Fact]
    public void New_toast_replaces_old_and_restarts_countdown()
    {
        using var toast = Create();
        toast.ShowCountdown("A", "{0}", TimeSpan.FromSeconds(30));
        _time.Advance(TimeSpan.FromSeconds(25));
        toast.ShowCountdown("B", "{0}", TimeSpan.FromSeconds(30));

        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.True(toast.IsVisible);
        Assert.Equal("B", toast.Message);
        Assert.Equal("20", toast.Detail);
    }

    [Fact]
    public void Hide_stops_countdown()
    {
        using var toast = Create();
        toast.ShowCountdown("A", "{0}", TimeSpan.FromSeconds(30));
        toast.Hide();

        Assert.False(toast.IsVisible);
        _time.Advance(TimeSpan.FromSeconds(1));
        Assert.False(toast.IsVisible);
        Assert.Equal(0, toast.SecondsLeft);
    }

    [Fact]
    public void Message_without_countdown_hides_after_a_few_seconds()
    {
        using var toast = Create();
        toast.ShowMessage("Ошибка");

        Assert.True(toast.IsVisible);
        Assert.False(toast.HasCountdown);
        Assert.Null(toast.Detail);
        _time.Advance(ToastViewModel.MessageDuration);
        Assert.False(toast.IsVisible);
    }

    [Fact]
    public void Changes_go_through_post()
    {
        var queue = new List<Action>();
        using var toast = new ToastViewModel(_time, queue.Add);
        toast.ShowCountdown("A", "{0}", TimeSpan.FromSeconds(30));

        Assert.False(toast.IsVisible);
        Assert.Single(queue);
        queue[0]();
        Assert.True(toast.IsVisible);
    }

    [Fact]
    public void Rejects_non_positive_duration()
    {
        using var toast = Create();
        Assert.Throws<ArgumentOutOfRangeException>(() => toast.ShowCountdown("A", "{0}", TimeSpan.Zero));
    }
}
