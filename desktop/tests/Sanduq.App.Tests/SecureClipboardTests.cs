using System.Text;
using Avalonia.Input;
using Microsoft.Extensions.Time.Testing;
using Sanduq.App.Services.Clipboard;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

public sealed class SecureClipboardTests
{
    // Тестовые значения, не секреты; в вывод не печатаются.
    private const string Secret = "s3cr3t-value";
    private static readonly TimeSpan ClearAfter = TimeSpan.FromSeconds(30);

    private readonly FakeClipboardBackend _backend = new();
    private readonly FakeVaultSession _session = new();
    private readonly FakeTimeProvider _time = new();

    private SecureClipboard Create(ClipboardSecretMarker marker = ClipboardSecretMarker.Kde) =>
        new(_backend, marker, _session, _time);

    [Fact]
    public async Task Set_puts_text_and_marker()
    {
        using var clipboard = Create(ClipboardSecretMarker.Kde);
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        Assert.Equal(Secret, _backend.Text);
        var hint = DataFormat.CreateBytesPlatformFormat(SecretClipboardFormats.KdePasswordManagerHint);
        Assert.Contains(hint, _backend.Data!.Formats);
        Assert.True(clipboard.HasPendingSecret);
        Assert.Equal(new SecureClipboardSupport(ClipboardSecretMarker.Kde, true), clipboard.Support);
    }

    [Fact]
    public async Task Clears_after_timeout_when_still_ours()
    {
        using var clipboard = Create();
        var released = 0;
        clipboard.Released += (_, _) => released++;
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        _time.Advance(ClearAfter - TimeSpan.FromMilliseconds(1));
        Assert.Equal(Secret, _backend.Text);

        _time.Advance(TimeSpan.FromMilliseconds(1));
        Assert.Null(_backend.Text);
        Assert.Equal(1, _backend.ClearCalls);
        Assert.Equal(1, released);
        Assert.False(clipboard.HasPendingSecret);
    }

    [Fact]
    public async Task Does_not_clear_what_user_copied_later()
    {
        using var clipboard = Create();
        var released = 0;
        clipboard.Released += (_, _) => released++;
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        _backend.CopyFromElsewhere("something else");

        _time.Advance(ClearAfter);

        Assert.Equal("something else", _backend.Text);
        Assert.Equal(0, _backend.ClearCalls);
        Assert.Equal(1, released);   // больше не отслеживаем
        Assert.False(clipboard.HasPendingSecret);
    }

    [Fact]
    public async Task Vault_lock_clears_immediately()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        _session.Lock();

        Assert.Null(_backend.Text);
        Assert.Equal(1, _backend.ClearCalls);
        Assert.False(clipboard.HasPendingSecret);
        // И таймер больше ничего не делает.
        _time.Advance(ClearAfter);
        Assert.Equal(1, _backend.ClearCalls);
    }

    [Fact]
    public async Task Vault_lock_keeps_foreign_content()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        _backend.CopyFromElsewhere("foreign");

        _session.Lock();

        Assert.Equal("foreign", _backend.Text);
        Assert.Equal(0, _backend.ClearCalls);
    }

    [Fact]
    public void Vault_lock_without_pending_secret_does_nothing()
    {
        using var clipboard = Create();
        _backend.CopyFromElsewhere(Secret);   // тот же текст, но копировали не мы

        _session.Lock();

        Assert.Equal(Secret, _backend.Text);
        Assert.Equal(0, _backend.ClearCalls);
    }

    [Fact]
    public async Task Copying_again_restarts_timer()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        _time.Advance(TimeSpan.FromSeconds(20));
        await clipboard.SetSecretAsync("second-value", ClearAfter);

        _time.Advance(TimeSpan.FromSeconds(20));   // 40 с от первого, 20 от второго
        Assert.Equal("second-value", _backend.Text);
        Assert.Equal(0, _backend.ClearCalls);

        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Null(_backend.Text);
        Assert.Equal(1, _backend.ClearCalls);
    }

    [Fact]
    public async Task Same_text_copied_again_also_restarts_timer()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        _time.Advance(TimeSpan.FromSeconds(25));
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        _time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(Secret, _backend.Text);
        _time.Advance(TimeSpan.FromSeconds(20));
        Assert.Null(_backend.Text);
    }

    [Fact]
    public async Task Rejected_marker_falls_back_to_plain_text_and_reports_it()
    {
        _backend.RejectExtraFormats = true;
        using var clipboard = Create(ClipboardSecretMarker.Windows);
        var changed = 0;
        clipboard.SupportChanged += (_, _) => changed++;

        await clipboard.SetSecretAsync(Secret, ClearAfter);

        Assert.Equal(Secret, _backend.Text);
        Assert.Equal(new DataFormat[] { DataFormat.Text }, _backend.Data!.Formats);
        Assert.False(clipboard.Support.IsMarkerApplied);
        Assert.Equal(1, changed);

        // Следующие копирования сразу без маркера; очистка работает как обычно.
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        Assert.Equal(1, changed);
        _time.Advance(ClearAfter);
        Assert.Null(_backend.Text);
    }

    [Fact]
    public async Task Without_marker_copies_plain_text()
    {
        using var clipboard = Create(ClipboardSecretMarker.None);
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        Assert.Equal(new DataFormat[] { DataFormat.Text }, _backend.Data!.Formats);
        Assert.False(clipboard.Support.IsMarkerApplied);
        _time.Advance(ClearAfter);
        Assert.Null(_backend.Text);
    }

    [Fact]
    public async Task Write_failure_propagates_and_nothing_is_tracked()
    {
        _backend.FailWrites = true;
        using var clipboard = Create();

        await Assert.ThrowsAsync<InvalidOperationException>(() => clipboard.SetSecretAsync(Secret, ClearAfter));
        Assert.False(clipboard.HasPendingSecret);
    }

    [Fact]
    public async Task Read_failure_on_clear_is_swallowed()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        _backend.FailReads = true;

        _time.Advance(ClearAfter);   // не бросает в поток таймера

        Assert.False(clipboard.HasPendingSecret);
        Assert.Equal(0, _backend.ClearCalls);
    }

    [Fact]
    public async Task ClearNow_clears_our_text()
    {
        using var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);

        await clipboard.ClearNowAsync();

        Assert.Null(_backend.Text);
    }

    [Fact]
    public async Task Rejects_non_positive_timeout()
    {
        using var clipboard = Create();
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => clipboard.SetSecretAsync(Secret, TimeSpan.Zero));
        Assert.Null(_backend.Text);
    }

    [Fact]
    public async Task Dispose_unsubscribes_and_stops_timer()
    {
        var clipboard = Create();
        await clipboard.SetSecretAsync(Secret, ClearAfter);
        clipboard.Dispose();

        Assert.Equal(0, _session.LockedSubscribers);
        _time.Advance(ClearAfter);
        Assert.Equal(0, _backend.ClearCalls);
    }

    [Fact]
    public void Support_description_per_marker()
    {
        Assert.Contains("Win+V", new SecureClipboardSupport(ClipboardSecretMarker.Windows, true).Description);
        Assert.Contains("org.nspasteboard.ConcealedType", new SecureClipboardSupport(ClipboardSecretMarker.MacOS, true).Description);
        Assert.Contains("x-kde-passwordManagerHint", new SecureClipboardSupport(ClipboardSecretMarker.Kde, true).Description);
        var fallback = new SecureClipboardSupport(ClipboardSecretMarker.Kde, false).Description;
        Assert.Equal(new SecureClipboardSupport(ClipboardSecretMarker.None, false).Description, fallback);
        Assert.Contains("только текст", fallback);
    }
}

public sealed class SecretDataTransferTests
{
    [Theory]
    [InlineData(ClipboardSecretMarker.Windows, new[] { "ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" })]
    [InlineData(ClipboardSecretMarker.MacOS, new[] { "org.nspasteboard.ConcealedType" })]
    [InlineData(ClipboardSecretMarker.Kde, new[] { "x-kde-passwordManagerHint" })]
    [InlineData(ClipboardSecretMarker.None, new string[0])]
    public void Builds_text_plus_platform_markers(ClipboardSecretMarker marker, string[] expected)
    {
        var markers = SecretClipboardFormats.For(marker);
        var transfer = SecretDataTransfer.Create("value", markers);

        var item = Assert.Single(transfer.Items);
        Assert.Equal("value", transfer.TryGetText());
        Assert.Equal(
            new DataFormat[] { DataFormat.Text }.Concat(expected.Select(e => (DataFormat)DataFormat.CreateBytesPlatformFormat(e))),
            transfer.Formats);
        foreach (var m in markers)
        {
            var format = DataFormat.CreateBytesPlatformFormat(m.Name);
            Assert.Equal(DataFormatKind.Platform, format.Kind);
            Assert.Equal(m.Name, format.Identifier);
            Assert.Equal(m.Data, Assert.IsType<byte[]>(item.TryGetRaw(format)));
        }
    }

    [Fact]
    public void Kde_marker_value_is_secret()
    {
        var transfer = SecretDataTransfer.Create("value", SecretClipboardFormats.For(ClipboardSecretMarker.Kde));
        var raw = transfer.Items[0].TryGetRaw(DataFormat.CreateBytesPlatformFormat("x-kde-passwordManagerHint"));
        Assert.Equal("secret", Encoding.UTF8.GetString(Assert.IsType<byte[]>(raw)));
    }
}
