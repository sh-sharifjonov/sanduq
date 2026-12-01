using System.Diagnostics;

namespace Sanduq.Platform;

/// <summary>
/// Открывает ссылку через оболочку ОС (<c>UseShellExecute</c>). Ограничение схемы — только <c>http</c>/<c>https</c>:
/// запись хранилища не может запустить произвольную команду.
/// </summary>
public sealed class ShellUrlLauncher : IUrlLauncher
{
    public Task<bool> OpenAsync(string url)
    {
        if (Normalize(url) is not { } uri) return Task.FromResult(false);
        try
        {
            // null — нормальный исход: ссылку принял уже запущенный браузер (Windows). Ошибка — только исключение.
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true })?.Dispose();
            return Task.FromResult(true);
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException or PlatformNotSupportedException)
        {
            return Task.FromResult(false);
        }
    }

    /// <summary>
    /// Адрес для браузера или <c>null</c>. Без схемы (<c>github.com</c>, как хранят записи) — <c>https://</c>;
    /// любая схема, кроме <c>http</c>/<c>https</c>, отклоняется.
    /// </summary>
    public static Uri? Normalize(string? url)
    {
        var text = url?.Trim() ?? "";
        if (text.Length == 0) return null;
        if (!text.Contains("://", StringComparison.Ordinal)) text = "https://" + text;
        return Uri.TryCreate(text, UriKind.Absolute, out var uri)
               && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
               && uri.Host.Length > 0
            ? uri : null;
    }
}
