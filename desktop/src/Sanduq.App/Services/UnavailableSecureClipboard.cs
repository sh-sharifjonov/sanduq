using Sanduq.Platform;

namespace Sanduq.App.Services;

/// <summary>
/// ВРЕМЕННАЯ заглушка <see cref="ISecureClipboard"/>: реализацию для трёх ОС делает отдельная задача M3
/// («безопасный буфер обмена»). Регистрируется через <c>TryAdd</c>, поэтому настоящая реализация её заменяет.
/// Ничего не кладёт в буфер: экран показывает «копирование пока недоступно».
/// </summary>
public sealed class UnavailableSecureClipboard : ISecureClipboard
{
    public Task SetSecretAsync(string text, TimeSpan clearAfter) =>
        Task.FromException(new NotSupportedException("Secure clipboard is not implemented yet."));
}
