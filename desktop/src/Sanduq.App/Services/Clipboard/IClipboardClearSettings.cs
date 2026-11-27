namespace Sanduq.App.Services.Clipboard;

/// <summary>
/// Через сколько очищать буфер после копирования секрета. Пока — значение по умолчанию;
/// сервис настроек заменит регистрацию своей реализацией.
/// </summary>
public interface IClipboardClearSettings
{
    TimeSpan ClipboardClearAfter { get; }
}

/// <summary>SECURITY.md §3: 30 с.</summary>
public sealed class DefaultClipboardClearSettings : IClipboardClearSettings
{
    public static readonly TimeSpan Default = TimeSpan.FromSeconds(30);

    public TimeSpan ClipboardClearAfter => Default;
}
