using System.Text;

namespace Sanduq.Platform;

/// <summary>
/// Какой маркер «секрет» ставить рядом с текстом в буфере обмена (ARCHITECTURE.md §2.2).
/// Выбирает <see cref="PlatformServices.Create(Func{Sanduq.Core.Vault?})"/> по ОС; сами форматы —
/// <see cref="SecretClipboardFormats.For"/> (чистая функция, тестируется на любой ОС).
/// </summary>
public enum ClipboardSecretMarker
{
    /// <summary>Маркера нет: только текст и очистка по таймеру (запасной вариант).</summary>
    None,

    /// <summary>
    /// Windows: <c>ExcludeClipboardContentFromMonitorProcessing</c>, <c>CanIncludeInClipboardHistory = 0</c>,
    /// <c>CanUploadToCloudClipboard = 0</c> — не попадает в историю Win+V и облачный буфер.
    /// </summary>
    Windows,

    /// <summary>macOS: тип <c>org.nspasteboard.ConcealedType</c> (nspasteboard.org).</summary>
    MacOS,

    /// <summary>Linux: MIME <c>x-kde-passwordManagerHint</c> = <c>secret</c> (Klipper и совместимые менеджеры).</summary>
    Kde,
}

/// <summary>Дополнительный формат буфера: имя платформенного формата и его байты.</summary>
public sealed record ClipboardMarkerFormat(string Name, byte[] Data);

/// <summary>Форматы-маркеры для <see cref="ClipboardSecretMarker"/> (без зависимости от UI-фреймворка).</summary>
public static class SecretClipboardFormats
{
    public const string WindowsExcludeFromMonitor = "ExcludeClipboardContentFromMonitorProcessing";
    public const string WindowsCanIncludeInHistory = "CanIncludeInClipboardHistory";
    public const string WindowsCanUploadToCloud = "CanUploadToCloudClipboard";
    public const string MacConcealedType = "org.nspasteboard.ConcealedType";
    public const string KdePasswordManagerHint = "x-kde-passwordManagerHint";

    /// <summary>
    /// Форматы рядом с текстом. Содержимое маркеров не секретно: DWORD 0 на Windows
    /// (для <c>CanInclude…</c>/<c>CanUpload…</c> значение 0 = «нельзя»; первому формату важен сам факт),
    /// «secret» для KDE; на macOS важен только тип.
    /// </summary>
    public static IReadOnlyList<ClipboardMarkerFormat> For(ClipboardSecretMarker marker) => marker switch
    {
        ClipboardSecretMarker.None => [],
        ClipboardSecretMarker.Windows =>
        [
            new(WindowsExcludeFromMonitor, Dword0()),
            new(WindowsCanIncludeInHistory, Dword0()),
            new(WindowsCanUploadToCloud, Dword0()),
        ],
        ClipboardSecretMarker.MacOS => [new(MacConcealedType, Encoding.UTF8.GetBytes("1"))],
        ClipboardSecretMarker.Kde => [new(KdePasswordManagerHint, Encoding.UTF8.GetBytes("secret"))],
        _ => throw new ArgumentOutOfRangeException(nameof(marker), marker, null),
    };

    private static byte[] Dword0() => new byte[4];
}
