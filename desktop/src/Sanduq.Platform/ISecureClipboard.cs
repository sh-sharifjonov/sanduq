namespace Sanduq.Platform;

/// <summary>Буфер обмена для секретов (ARCHITECTURE.md §2.2). Реализации — M3.</summary>
public interface ISecureClipboard
{
    /// <summary>
    /// Положить секрет с маркером «секрет» для менеджеров истории буфера и очистить через
    /// <paramref name="clearAfter"/>, если там всё ещё наш текст.
    /// </summary>
    Task SetSecretAsync(string text, TimeSpan clearAfter);
}
