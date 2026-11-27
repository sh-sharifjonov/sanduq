namespace Sanduq.App.Services;

/// <summary>
/// Заготовка для блока «что поддерживается на этом устройстве»: умеет ли буфер обмена помечать секрет для
/// менеджеров истории (ARCHITECTURE.md §2.2, <c>ISecureClipboard</c>). У <c>ISecureClipboard</c> флага пока нет —
/// реализацию подставит задача безопасного буфера.
/// </summary>
public interface IClipboardSupportInfo
{
    /// <summary><c>true</c> / <c>false</c> — известно; <c>null</c> — реализация ещё не сообщает.</summary>
    bool? IsSecretMarkerSupported { get; }
}

/// <summary>По умолчанию: неизвестно (показывается честно — «нет данных»).</summary>
public sealed class UnknownClipboardSupportInfo : IClipboardSupportInfo
{
    public bool? IsSecretMarkerSupported => null;
}
