namespace Sanduq.Platform;

/// <summary>
/// Хранилище небольших секретов (refresh-токен Google) — ARCHITECTURE.md §2.2, SECURITY.md §4.
/// Значения — <c>byte[]</c>: вызывающий затирает свои копии (<c>CryptographicOperations.ZeroMemory</c>).
/// Ключ — непустая строка до 200 символов; секреты в логах и сообщениях исключений не появляются.
/// </summary>
public interface ISecretStore
{
    /// <summary>Сохранить (заменить) секрет.</summary>
    Task SetAsync(string key, byte[] secret);

    /// <summary>Секрет или <c>null</c>, если его нет.</summary>
    Task<byte[]?> GetAsync(string key);

    /// <summary>Удалить секрет; отсутствующий — не ошибка.</summary>
    Task DeleteAsync(string key);

    /// <summary>
    /// <c>true</c> — хранилище ОС (DPAPI / Keychain / Secret Service). <c>false</c> — запасной вариант
    /// (секрет зашифрован vault key, доступен только после разблокировки); UI показывает это
    /// в Настройках → Безопасность.
    /// </summary>
    bool IsOsBacked { get; }
}

/// <summary>Ошибка хранилища секретов (сообщение секретов не содержит).</summary>
public class SecretStoreException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>Запасное хранилище недоступно: хранилище Sanduq заблокировано.</summary>
public sealed class SecretStoreLockedException()
    : SecretStoreException("The secret store is available only while the vault is unlocked.");
