using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sanduq.Core.Model;

/// <summary>Расшифрованное содержимое хранилища: список записей + операции над ним.</summary>
public sealed class VaultData
{
    public const int CurrentSchema = 1;

    private readonly Dictionary<string, VaultEntry> _entries = new(StringComparer.Ordinal);
    private readonly TimeProvider _clock;

    public VaultData(TimeProvider? clock = null) => _clock = clock ?? TimeProvider.System;

    /// <summary>Все записи, включая tombstones, в каноническом порядке.</summary>
    public IReadOnlyList<VaultEntry> AllEntries => Sorted(_entries.Values);

    /// <summary>Только «живые» записи — для UI.</summary>
    public IReadOnlyList<VaultEntry> Entries => Sorted(_entries.Values.Where(e => !e.Deleted));

    public VaultEntry? Find(string id) =>
        _entries.TryGetValue(id.ToLowerInvariant(), out var e) && !e.Deleted ? e : null;

    /// <summary>Добавить новую запись. Id, CreatedAt, UpdatedAt проставляются автоматически.</summary>
    public VaultEntry Add(VaultEntry draft)
    {
        var now = Now();
        var entry = draft.Normalized() with { Id = Guid.NewGuid().ToString("D"), CreatedAt = now, UpdatedAt = now, Deleted = false };
        _entries.Add(entry.Id, entry);
        return entry;
    }

    /// <summary>Сохранить изменения существующей записи.</summary>
    public VaultEntry Update(VaultEntry changed)
    {
        var id = changed.Id.ToLowerInvariant();
        if (!_entries.TryGetValue(id, out var old) || old.Deleted)
            throw new KeyNotFoundException($"Entry {id} not found.");
        var entry = changed.Normalized() with
        {
            Id = id, CreatedAt = old.CreatedAt, Deleted = false, UpdatedAt = NextTimestamp(old),
        };
        _entries[id] = entry;
        return entry;
    }

    /// <summary>Удаление = tombstone (раздел 4 спецификации).</summary>
    public void Delete(string id)
    {
        id = id.ToLowerInvariant();
        if (!_entries.TryGetValue(id, out var old) || old.Deleted) return;
        _entries[id] = new VaultEntry
        {
            Id = id, CreatedAt = old.CreatedAt, UpdatedAt = NextTimestamp(old), Deleted = true,
        };
    }

    /// <summary>Заменить содержимое (после слияния или загрузки).</summary>
    internal void ReplaceAll(IEnumerable<VaultEntry> entries)
    {
        _entries.Clear();
        foreach (var e in entries.Select(x => x.Normalized()))
            _entries[e.Id] = e;
    }

    private long Now() => _clock.GetUtcNow().ToUnixTimeMilliseconds();
    private long NextTimestamp(VaultEntry old) => Math.Max(Now(), old.UpdatedAt + 1);

    internal static IReadOnlyList<VaultEntry> Sorted(IEnumerable<VaultEntry> entries) =>
        entries.OrderBy(e => e.CreatedAt).ThenBy(e => e.Id, StringComparer.Ordinal).ToList();

    // ---- сериализация полезной нагрузки ----

    private sealed class Payload
    {
        [JsonPropertyName("schema")] public int Schema { get; set; } = CurrentSchema;
        [JsonPropertyName("entries")] public List<VaultEntry> Entries { get; set; } = [];
    }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        // Пароли могут содержать любые символы; JSON сам по себе — внутри шифротекста.
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    internal byte[] ToUtf8Json() =>
        JsonSerializer.SerializeToUtf8Bytes(new Payload { Entries = AllEntries.ToList() }, JsonOptions);

    internal static VaultData FromUtf8Json(byte[] json, TimeProvider? clock = null)
    {
        Payload? payload;
        try { payload = JsonSerializer.Deserialize<Payload>(json, JsonOptions); }
        catch (JsonException e) { throw new VaultFormatException($"Invalid payload: {e.Message}"); }
        if (payload is null) throw new VaultFormatException("Empty payload.");
        if (payload.Schema != CurrentSchema) throw new VaultFormatException($"Unsupported schema {payload.Schema}.");

        var data = new VaultData(clock);
        data.ReplaceAll(payload.Entries ?? []);
        return data;
    }
}
