using System.Diagnostics;
using System.Text.RegularExpressions;

namespace Sanduq.Platform;

/// <summary>
/// Открывает ссылку через оболочку ОС (<c>UseShellExecute</c>). Ограничение схемы — только <c>http</c>/<c>https</c>:
/// запись хранилища не может запустить произвольную команду.
/// </summary>
public sealed partial class ShellUrlLauncher : IUrlLauncher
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
    /// Адрес для браузера или <c>null</c>. Правила — как у Mobile (<c>webUrl</c> в <c>entryDetail.ts</c>):
    /// <c>http</c>/<c>https</c> с хостом — как есть; «голый» хост с точкой, <c>host:port</c> или <c>localhost</c> —
    /// с <c>https://</c>; любая другая схема (<c>mailto:</c>, <c>ms-settings:</c>, <c>file:</c>…), <c>//host</c>,
    /// пробелы и строки без точки («мой банк») — <c>null</c>.
    /// </summary>
    public static Uri? Normalize(string? url)
    {
        var text = url?.Trim() ?? "";
        if (text.Length == 0 || text.Any(char.IsWhiteSpace) || text.StartsWith("//", StringComparison.Ordinal)) return null;
        if (!HttpScheme().IsMatch(text))
        {
            if (Scheme().IsMatch(text) && !HostPort().IsMatch(text)) return null;
            if (!BareHost().IsMatch(text)) return null;
            text = "https://" + text;
        }
        return Uri.TryCreate(text, UriKind.Absolute, out var uri)
               && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
               && uri.Host.Length > 0
            ? uri : null;
    }

    [GeneratedRegex("^https?:", RegexOptions.IgnoreCase)]
    private static partial Regex HttpScheme();

    [GeneratedRegex("^[a-z][a-z0-9+.-]*:", RegexOptions.IgnoreCase)]
    private static partial Regex Scheme();

    [GeneratedRegex(@"^[^/?#:]+:\d+(?:[/?#]|$)")]
    private static partial Regex HostPort();

    [GeneratedRegex(@"^(?:[^/?#]+\.[^/?#]+|localhost(?:[:/?#]|$))", RegexOptions.IgnoreCase)]
    private static partial Regex BareHost();
}
