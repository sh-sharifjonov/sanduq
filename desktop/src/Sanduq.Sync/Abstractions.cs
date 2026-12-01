namespace Sanduq.Sync;

/// <summary>Метаданные файла в Drive. <see cref="Version"/> монотонно растёт при любом изменении.</summary>
public sealed record RemoteFileInfo(string FileId, long Version, DateTimeOffset ModifiedTime);

/// <summary>Удалённое хранилище (Drive <c>appDataFolder/vault.sanduq</c>). Ошибки — <see cref="RemoteStorageException"/>.</summary>
public interface IRemoteVaultStorage
{
    /// <summary>null — файла нет.</summary>
    Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct);
    Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct);
    /// <summary>Создать (<paramref name="existing"/> = null) или обновить файл.</summary>
    Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct);

    /// <summary>Адрес почты аккаунта хранилища (для строки статуса); <c>null</c> — неизвестен.</summary>
    Task<string?> GetAccountEmailAsync(CancellationToken ct) => Task.FromResult<string?>(null);

    // ---- лишние файлы vault.sanduq (SYNC.md, «Несколько файлов в Drive») ----
    // Основной файл — самый старый по createdTime; Get/Download/Upload работают только с ним.
    // Реализации с единственным файлом (фейки) могут не переопределять эти методы.

    /// <summary>Остальные файлы <c>vault.sanduq</c> кроме основного (обычно пусто).</summary>
    Task<IReadOnlyList<RemoteFileInfo>> ListDuplicatesAsync(CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<RemoteFileInfo>>([]);

    /// <summary>Скачать лишний файл по id.</summary>
    Task<string> DownloadDuplicateAsync(string fileId, CancellationToken ct) =>
        throw new NotSupportedException("This storage has no duplicate files.");

    /// <summary>Удалить лишний файл (уже слитый в основной). Отсутствующий — не ошибка.</summary>
    Task DeleteDuplicateAsync(string fileId, CancellationToken ct) =>
        throw new NotSupportedException("This storage has no duplicate files.");
}

/// <summary>Локальная копия: <c>vault.sanduq</c> + <c>sync-state.json</c>. Запись атомарна.</summary>
public interface ILocalVaultStore
{
    /// <summary>null — локального файла нет.</summary>
    Task<string?> ReadVaultAsync(CancellationToken ct);
    /// <summary>Атомарно: tmp в том же каталоге + rename.</summary>
    Task WriteVaultAsync(string json, CancellationToken ct);
    /// <summary>Нет файла или он испорчен — <see cref="SyncState.Empty"/>.</summary>
    Task<SyncState> ReadStateAsync(CancellationToken ct);
    Task WriteStateAsync(SyncState state, CancellationToken ct);
}

/// <summary>Состояние синхронизации (секретов не содержит). <c>Dirty</c> — есть правки, не загруженные в Drive.</summary>
public sealed record SyncState(string? RemoteFileId, long? LastSyncedVersion, DateTimeOffset? LastSyncedAt, bool Dirty)
{
    /// <summary>Ни разу не синхронизировались: следующий синк пойдёт через загрузку или слияние.</summary>
    public static SyncState Empty { get; } = new(null, null, null, false);
}

/// <summary>Классы ошибок удалённого хранилища (SYNC.md, «Ошибки»).</summary>
public enum RemoteErrorKind
{
    /// <summary>Нет сети, 5xx, 429, таймаут — повторить позже.</summary>
    Transient,
    /// <summary>401, и обновить токен не удалось — нужен вход в Google.</summary>
    Unauthorized,
    /// <summary>403 — доступ к Drive отозван.</summary>
    Forbidden,
}

/// <summary>Ошибка удалённого хранилища; реализация <see cref="IRemoteVaultStorage"/> переводит HTTP-ошибки в неё.</summary>
public sealed class RemoteStorageException(RemoteErrorKind kind, string message, Exception? inner = null)
    : Exception(message, inner)
{
    public RemoteErrorKind Kind { get; } = kind;
}
