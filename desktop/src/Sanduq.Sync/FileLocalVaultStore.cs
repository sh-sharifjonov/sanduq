using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sanduq.Sync;

/// <summary>
/// Локальная копия в каталоге данных (App передаёт <c>IAppPaths.DataDir</c>): <c>vault.sanduq</c> и
/// <c>sync-state.json</c>. Каждая запись атомарна: временный файл в том же каталоге → flush на диск →
/// <see cref="File.Move(string, string, bool)"/> с заменой (rename на Unix, MoveFileEx REPLACE_EXISTING на Windows).
/// Прерванная запись оставляет только мусорный <c>*.tmp</c>, который чтение не трогает.
/// </summary>
/// <remarks>
/// Права на файлы — забота платформы: Sync не знает про ОС (CLAUDE.md). <paramref name="protectNewFile"/>
/// вызывается для каждого нового временного файла <b>до</b> записи содержимого; rename сохраняет его права.
/// На Unix Platform передаёт <c>p =&gt; File.SetUnixFileMode(p, UserRead | UserWrite)</c> (0600), на Windows —
/// null (ACL профиля пользователя по умолчанию). <c>FileStreamOptions.UnixCreateMode</c> не подходит:
/// на Windows его установка бросает <see cref="PlatformNotSupportedException"/>, и пришлось бы проверять ОС здесь.
/// </remarks>
public sealed class FileLocalVaultStore : ILocalVaultStore
{
    public const string VaultFileName = "vault.sanduq";
    public const string StateFileName = "sync-state.json";

    private static readonly UTF8Encoding Utf8NoBom = new(encoderShouldEmitUTF8Identifier: false);
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
    };

    private readonly string _directory;
    private readonly Action<string>? _protectNewFile;

    public FileLocalVaultStore(string directory, Action<string>? protectNewFile = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(directory);
        _directory = directory;
        _protectNewFile = protectNewFile;
    }

    public string VaultPath => Path.Combine(_directory, VaultFileName);
    public string StatePath => Path.Combine(_directory, StateFileName);

    public Task<string?> ReadVaultAsync(CancellationToken ct) => ReadTextAsync(VaultPath, ct);

    public Task WriteVaultAsync(string json, CancellationToken ct) => WriteAtomicAsync(VaultPath, json, ct);

    public async Task<SyncState> ReadStateAsync(CancellationToken ct)
    {
        var text = await ReadTextAsync(StatePath, ct);
        if (text is null) return SyncState.Empty;
        try
        {
            var dto = JsonSerializer.Deserialize<StateDto>(text, JsonOptions);
            return dto is null ? SyncState.Empty
                : new SyncState(dto.RemoteFileId, dto.LastSyncedVersion, dto.LastSyncedAt, dto.Dirty);
        }
        // Испорченное состояние безопасно сбросить: без lastSyncedVersion следующий синк скачает и сольёт.
        catch (JsonException) { return SyncState.Empty; }
    }

    public Task WriteStateAsync(SyncState state, CancellationToken ct)
    {
        var dto = new StateDto
        {
            RemoteFileId = state.RemoteFileId, LastSyncedVersion = state.LastSyncedVersion,
            LastSyncedAt = state.LastSyncedAt, Dirty = state.Dirty,
        };
        return WriteAtomicAsync(StatePath, JsonSerializer.Serialize(dto, JsonOptions), ct);
    }

    private static async Task<string?> ReadTextAsync(string path, CancellationToken ct)
    {
        try { return await File.ReadAllTextAsync(path, Utf8NoBom, ct); }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }
    }

    private async Task WriteAtomicAsync(string target, string content, CancellationToken ct)
    {
        Directory.CreateDirectory(_directory);
        var tmp = Path.Combine(_directory, $"{Path.GetFileName(target)}.{Guid.NewGuid():N}.tmp");
        try
        {
            await using (var fs = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
                             bufferSize: 4096, useAsync: true))
            {
                _protectNewFile?.Invoke(tmp);
                await fs.WriteAsync(Utf8NoBom.GetBytes(content), ct);
                fs.Flush(flushToDisk: true);
            }
            File.Move(tmp, target, overwrite: true);
        }
        catch
        {
            try { File.Delete(tmp); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            throw;
        }
    }

    private sealed class StateDto
    {
        [JsonPropertyName("remoteFileId")] public string? RemoteFileId { get; set; }
        [JsonPropertyName("lastSyncedVersion")] public long? LastSyncedVersion { get; set; }
        [JsonPropertyName("lastSyncedAt")] public DateTimeOffset? LastSyncedAt { get; set; }
        [JsonPropertyName("dirty")] public bool Dirty { get; set; }
    }
}
