using Microsoft.Extensions.Time.Testing;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Tests;

public sealed class StatusBarRightTests : IDisposable
{
    private sealed class Idle : IIdleCountdown { public TimeSpan? IdleRemaining { get; set; } }
    private sealed class Acc(string? email) : IAccountInfo { public string? Email { get; } = email; }

    private readonly TestApp _app = new();
    private FakeTimeProvider Time => _app.Time;

    public void Dispose() => _app.Dispose();

    private (StatusBarViewModel Bar, ToastViewModel Toast, Idle Idle) Create(string? email = "shuhrat@example.com")
    {
        var toast = new ToastViewModel(Time, a => a());
        var idle = new Idle { IdleRemaining = TimeSpan.FromSeconds(272) };
        var bar = new StatusBarViewModel(_app.Get<ISyncService>(), Time, InlineUiDispatcher.Instance, toast, idle, new Acc(email));
        return (bar, toast, idle);
    }

    [Fact]
    public void RightText_ShowsCountsAccountAndAutoLock()
    {
        var (bar, _, _) = Create();
        bar.SetEntryCounts(12, 12);
        Assert.Equal("12 из 12 записей · shuhrat@example.com · Автоблок 4:32", bar.RightText);
        Assert.True(bar.HasRightText);
    }

    [Fact]
    public void RightText_FilteredCounts_And_LongEmailShortened()
    {
        var (bar, _, _) = Create("very.long.address.of.user@example.org");
        bar.SetEntryCounts(3, 12);
        Assert.StartsWith("3 из 12 записей · very.long.address.of.us…", bar.RightText);
    }

    [Fact]
    public void RightText_SkipsUnknownParts()
    {
        var (bar, _, idle) = Create(email: null);
        idle.IdleRemaining = null;
        Assert.False(bar.HasRightText);
        bar.SetEntryCounts(1, 2);
        Assert.Equal("1 из 2 записей", bar.RightText);
    }

    [Fact]
    public void ShortEmail_Boundaries()
    {
        Assert.Null(StatusBarViewModel.ShortEmail(" "));
        Assert.Equal(new string('a', 24), StatusBarViewModel.ShortEmail(new string('a', 24)));
        Assert.Equal(new string('a', 23) + "…", StatusBarViewModel.ShortEmail(new string('a', 25)));
    }

    [Fact]
    public void RightText_AutoLockRefreshesWithTimer()
    {
        var (bar, _, idle) = Create();
        bar.Attach();
        var changed = 0;
        bar.PropertyChanged += (_, e) => { if (e.PropertyName == nameof(StatusBarViewModel.RightText)) changed++; };
        idle.IdleRemaining = TimeSpan.FromSeconds(59.5);
        Time.Advance(TimeSpan.FromSeconds(1));
        Assert.True(changed > 0);
        Assert.Contains("Автоблок 1:00", bar.RightText);
        bar.Detach();
    }

    [Fact]
    public void CopyMessage_ReplacesSyncText_WithLiveCountdown()
    {
        var (bar, toast, _) = Create();
        bar.Attach();
        var sync = bar.Text;
        toast.ShowCountdown("Пароль скопирован", "очистится через {0} с", TimeSpan.FromSeconds(30));
        Assert.True(bar.IsCopyMessage);
        Assert.Equal("Пароль скопирован · очистится через 30 с", bar.Text);
        Time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal("Пароль скопирован · очистится через 20 с", bar.Text);
        Time.Advance(TimeSpan.FromSeconds(21));
        Assert.False(bar.IsCopyMessage);
        Assert.Equal(sync, bar.Text);
        bar.Detach();
    }
}
