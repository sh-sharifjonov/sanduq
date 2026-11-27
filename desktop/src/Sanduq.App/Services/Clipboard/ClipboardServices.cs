using Avalonia.Threading;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Sanduq.App.ViewModels;
using Sanduq.Platform;

namespace Sanduq.App.Services.Clipboard;

/// <summary>Регистрация безопасного буфера и toast (одна строка в <see cref="AppServices.AddSanduqApp"/>).</summary>
public static class ClipboardServices
{
    /// <summary>
    /// <see cref="ISecureClipboard"/> (<see cref="SecureClipboard"/>, маркер — из <see cref="PlatformServices"/>,
    /// без платформы — <see cref="ClipboardSecretMarker.None"/>), <see cref="IClipboardClearSettings"/> по умолчанию,
    /// <see cref="ToastViewModel"/>, <see cref="ISecretCopyService"/>. Уже зарегистрированные
    /// <see cref="IClipboardBackend"/>, <see cref="IClipboardClearSettings"/>, <see cref="TimeProvider"/> не заменяются.
    /// </summary>
    public static IServiceCollection AddSanduqClipboard(this IServiceCollection services)
    {
        services.TryAddSingleton<IClipboardBackend, AvaloniaClipboardBackend>();
        services.TryAddSingleton<IClipboardClearSettings, DefaultClipboardClearSettings>();
        services.AddSingleton(sp => new SecureClipboard(
            sp.GetRequiredService<IClipboardBackend>(),
            sp.GetService<PlatformServices>()?.ClipboardMarker ?? ClipboardSecretMarker.None,
            sp.GetRequiredService<IVaultSession>(),
            sp.GetService<TimeProvider>()));
        services.AddSingleton<ISecureClipboard>(sp => sp.GetRequiredService<SecureClipboard>());
        services.AddSingleton(sp => new ToastViewModel(
            sp.GetService<TimeProvider>() ?? TimeProvider.System,
            a => Dispatcher.UIThread.Post(a)));
        services.AddSingleton<ISecretCopyService, SecretCopyService>();
        return services;
    }

    /// <summary>
    /// При выходе (<c>IClassicDesktopStyleApplicationLifetime.Exit</c>, UI-поток): очистить буфер, если там наш
    /// секрет, — на Windows и macOS содержимое переживает процесс. Ждёт не дольше <paramref name="timeout"/>.
    /// </summary>
    public static void ClearOnExit(IServiceProvider services, TimeSpan? timeout = null)
    {
        if (services.GetService<SecureClipboard>() is not { HasPendingSecret: true } clipboard) return;
        using var cts = new CancellationTokenSource(timeout ?? TimeSpan.FromSeconds(1));
        var clear = clipboard.ClearNowAsync();
        clear.ContinueWith(_ =>
        {
            try { cts.Cancel(); } catch (ObjectDisposedException) { }
        }, TaskScheduler.Default);
        if (!clear.IsCompleted) Dispatcher.UIThread.MainLoop(cts.Token);
    }
}
