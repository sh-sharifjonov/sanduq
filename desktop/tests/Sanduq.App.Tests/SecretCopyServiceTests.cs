using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Sanduq.App.Services;
using Sanduq.App.Services.Clipboard;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

public sealed class SecretCopyServiceTests
{
    private const string Secret = "s3cr3t-value";

    private sealed class FixedSettings(TimeSpan value) : IClipboardClearSettings
    {
        public TimeSpan ClipboardClearAfter => value;
    }

    private readonly FakeClipboardBackend _backend = new();
    private readonly FakeVaultSession _session = new();
    private readonly FakeTimeProvider _time = new();

    [Fact]
    public async Task Copy_uses_timeout_from_settings_and_shows_countdown()
    {
        using var clipboard = new SecureClipboard(_backend, ClipboardSecretMarker.Kde, _session, _time);
        using var toast = new ToastViewModel(_time, a => a());
        using var service = new SecretCopyService(clipboard, new FixedSettings(TimeSpan.FromSeconds(12)), toast);

        Assert.True(await service.CopyAsync(Secret));

        Assert.Equal(Secret, _backend.Text);
        Assert.True(toast.IsVisible);
        Assert.Equal("Пароль скопирован", toast.Message);
        Assert.Equal("очистится через 12 с", toast.Detail);

        _time.Advance(TimeSpan.FromSeconds(12));
        Assert.Null(_backend.Text);
        Assert.False(toast.IsVisible);
    }

    [Fact]
    public async Task Login_has_its_own_message()
    {
        using var clipboard = new SecureClipboard(_backend, ClipboardSecretMarker.None, _session, _time);
        using var toast = new ToastViewModel(_time, a => a());
        using var service = new SecretCopyService(clipboard, new DefaultClipboardClearSettings(), toast);

        await service.CopyAsync("user", CopiedItem.Login);

        Assert.Equal("Логин скопирован", toast.Message);
        Assert.Equal("очистится через 30 с", toast.Detail);
    }

    [Fact]
    public async Task Lock_clears_clipboard_and_hides_toast()
    {
        using var clipboard = new SecureClipboard(_backend, ClipboardSecretMarker.Kde, _session, _time);
        using var toast = new ToastViewModel(_time, a => a());
        using var service = new SecretCopyService(clipboard, new DefaultClipboardClearSettings(), toast);
        await service.CopyAsync(Secret);

        _session.Lock();

        Assert.Null(_backend.Text);
        Assert.False(toast.IsVisible);
    }

    [Fact]
    public async Task Failure_shows_error_without_countdown()
    {
        _backend.FailWrites = true;
        using var clipboard = new SecureClipboard(_backend, ClipboardSecretMarker.Kde, _session, _time);
        using var toast = new ToastViewModel(_time, a => a());
        using var service = new SecretCopyService(clipboard, new DefaultClipboardClearSettings(), toast);

        Assert.False(await service.CopyAsync(Secret));

        Assert.True(toast.IsVisible);
        Assert.False(toast.HasCountdown);
        Assert.Contains("Не удалось", toast.Message);
    }

    [Fact]
    public void Default_timeout_is_30_seconds() =>
        Assert.Equal(TimeSpan.FromSeconds(30), new DefaultClipboardClearSettings().ClipboardClearAfter);

    [Fact]
    public void Registered_in_app_container()
    {
        using var app = new TestApp();

        var clipboard = app.Get<ISecureClipboard>();
        Assert.Same(app.Get<SecureClipboard>(), clipboard);
        // Без PlatformServices (тестовый контейнер) — запасной вариант без маркера.
        Assert.Equal(new SecureClipboardSupport(ClipboardSecretMarker.None, false), app.Get<SecureClipboard>().Support);
        Assert.IsType<AvaloniaClipboardBackend>(app.Get<IClipboardBackend>());
        // Таймаут — из настроек (clipboardClearSeconds): одна регистрация, сервис настроек.
        Assert.Same(app.Get<ISettingsService>(), app.Get<IClipboardClearSettings>());
        Assert.Same(app.Get<ToastViewModel>(), app.Get<ToastViewModel>());
        Assert.IsType<SecretCopyService>(app.Get<ISecretCopyService>());
    }

    [Fact]
    public void Settings_registered_earlier_win()
    {
        var services = new ServiceCollection();
        var settings = new FixedSettings(TimeSpan.FromSeconds(5));
        services.AddSingleton<IClipboardClearSettings>(settings);
        services.AddSanduqApp();
        using var provider = services.BuildServiceProvider();

        Assert.Same(settings, provider.GetRequiredService<IClipboardClearSettings>());
    }

    [Fact]
    public void VaultSession_raises_Locked_only_when_something_was_open()
    {
        using var session = new VaultSession();
        var locked = 0;
        session.Locked += (_, _) => locked++;

        session.Lock();
        Assert.Equal(0, locked);

        session.Open(Vault.Create(TestApp.GoodPassword, TestApp.FastKdf));
        session.Lock();
        Assert.Equal(1, locked);
        Assert.Null(session.Current);
    }
}
