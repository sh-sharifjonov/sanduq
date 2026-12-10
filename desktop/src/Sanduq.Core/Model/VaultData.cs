using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sanduq.Core.Model;

/// <summary>Расшифрованное содержимое хранилища: папки и записи + операции над ними.</summary>
public sealed class VaultData
{
    public const int CurrentSchema = 1;

    private readonly Dictionary<string, VaultEntry> _entries = new(StringComparer.Ordinal);
    private readonly Dictionary<string, VaultFolder> _folders = new(StringComparer.Ordinal);
    private readonly TimeProvider _clock;

    public VaultData(TimeProvider? clock = null) => _clock = clock ?? TimeProvider.System;

    // ---------------- записи ----------------

    /// <summary>Все записи, включая tombstones, в каноническом порядке.</summary>
    public IReadOnlyList<VaultEntry> AllEntries => Sorted(_entries.Values);

    /// <summary>Только «живые» записи — для UI.</summary>
    public IReadOnlyList<VaultEntry> Entries => Sorted(_entries.Values.Where(e => !e.Deleted));

    public VaultEntry? Find(string id) =>
        _entries.TryGetValue(id.ToLowerInvariant(), out var e) && !e.Deleted ? e : null;

    /// <summary>Добавить новую запись. Id, CreatedAt, UpdatedAt проставляются автоматически.</summary>
    public VaultEntry Add(VaultEntry draft)
    {
        ValidateTags(draft.Tags);
        var now = Now();
        var entry = draft.Normalized() with { Id = Guid.NewGuid().ToString("D"), CreatedAt = now, UpdatedAt = now, Deleted = false };
        RequireFolderOrRoot(entry.FolderId);
        _entries.Add(entry.Id, entry);
        return entry;
    }

    /// <summary>Сохранить изменения существующей записи.</summary>
    public VaultEntry Update(VaultEntry changed)
    {
        var id = changed.Id.ToLowerInvariant();
        if (!_entries.TryGetValue(id, out var old) || old.Deleted)
            throw new KeyNotFoundException($"Entry {id} not found.");
        ValidateTags(changed.Tags);
        var entry = changed.Normalized() with
        {
            Id = id, CreatedAt = old.CreatedAt, Deleted = false, UpdatedAt = NextTimestamp(old.UpdatedAt),
        };
        // Висячую ссылку, пришедшую с синхронизацией, не трогаем; новую — не допускаем.
        if (entry.FolderId != old.FolderId) RequireFolderOrRoot(entry.FolderId);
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
            Id = id, CreatedAt = old.CreatedAt, UpdatedAt = NextTimestamp(old.UpdatedAt), Deleted = true,
        };
    }

    /// <summary>Перенести запись в папку (<c>null</c>/"" — в корень).</summary>
    public VaultEntry MoveEntry(string entryId, string? folderId)
    {
        var old = Find(entryId) ?? throw new KeyNotFoundException($"Entry {entryId} not found.");
        var target = (folderId ?? "").ToLowerInvariant();
        RequireFolderOrRoot(target);
        var entry = old with { FolderId = target, UpdatedAt = NextTimestamp(old.UpdatedAt) };
        _entries[entry.Id] = entry;
        return entry;
    }

    /// <summary>
    /// Живые записи в папке (<c>null</c>/"" — корень) по эффективному расположению (§4.1).
    /// <paramref name="recursive"/> — вместе с подпапками; для корня это всё хранилище.
    /// </summary>
    public IReadOnlyList<VaultEntry> EntriesIn(string? folderId, bool recursive)
    {
        var target = (folderId ?? "").ToLowerInvariant();
        var r = Resolve();
        if (target != "" && !r.IsLive(target)) throw new KeyNotFoundException($"Folder {target} not found.");
        return Entries.Where(e =>
        {
            var f = r.FolderOf(e.FolderId);
            if (!recursive) return f == target;
            return target == "" || (f != "" && r.IsSelfOrDescendant(f, target));
        }).ToList();
    }

    /// <summary>
    /// Поиск по всему хранилищу (UI.md): живые записи, у которых подстрока <paramref name="query"/> входит
    /// в title, username, url или один из тегов — без учёта регистра. Пароль и заметки не ищутся.
    /// Пустой/пробельный запрос — все живые записи. Порядок — канонический, как <see cref="Entries"/>.
    /// Сравнение то же, что <c>Vault.search</c> в sanduq.ts: NFC → ToLowerInvariant → ординальный Contains.
    /// </summary>
    public IReadOnlyList<VaultEntry> Search(string? query)
    {
        var needle = SearchKey(query).Trim();
        if (needle.Length == 0) return Entries;
        return Entries.Where(e =>
                SearchKey(e.Title).Contains(needle, StringComparison.Ordinal)
                || SearchKey(e.Username).Contains(needle, StringComparison.Ordinal)
                || SearchKey(e.Url).Contains(needle, StringComparison.Ordinal)
                || e.Tags.Any(t => SearchKey(t).Contains(needle, StringComparison.Ordinal)))
            .ToList();
    }

    /// <summary>Строка для сравнения при поиске: NFC (как пароль, VAULT_FORMAT.md) и нижний регистр (invariant).</summary>
    internal static string SearchKey(string? s)
    {
        s ??= "";
        try { s = s.Normalize(System.Text.NormalizationForm.FormC); }
        catch (ArgumentException) { /* непарный суррогат: сравниваем как есть, как и JS */ }
        return s.ToLowerInvariant();
    }

    /// <summary>Теги живых записей с числом записей: по убыванию частоты, затем по тегу (ординально).</summary>
    public IReadOnlyList<(string Tag, int Count)> Tags =>
        Entries.SelectMany(e => e.Tags)
            .GroupBy(t => t, StringComparer.Ordinal)
            .Select(g => (Tag: g.Key, Count: g.Count()))
            .OrderByDescending(t => t.Count).ThenBy(t => t.Tag, StringComparer.Ordinal)
            .ToList();

    // ---------------- папки ----------------

    /// <summary>Все папки, включая tombstones, в каноническом порядке.</summary>
    public IReadOnlyList<VaultFolder> AllFolders => Sorted(_folders.Values);

    /// <summary>Только живые папки (плоский список; дерево — <see cref="FolderTree"/>).</summary>
    public IReadOnlyList<VaultFolder> Folders => Sorted(_folders.Values.Where(f => !f.Deleted));

    public VaultFolder? FindFolder(string id) =>
        _folders.TryGetValue(id.ToLowerInvariant(), out var f) && !f.Deleted ? f : null;

    /// <summary>Эффективное расположение (§4.1) — для UI и проверок.</summary>
    public ResolvedFolders Resolve() => FolderResolver.Resolve(_folders.Values);

    public VaultFolder AddFolder(string name, string? parentId = null)
    {
        var validName = VaultFolder.ValidateName(name);
        var parent = (parentId ?? "").ToLowerInvariant();
        var r = Resolve();
        RequireFolderOrRoot(parent, r);
        if (parent != "" && r.Depths[parent] >= FolderResolver.MaxDepth)
            throw new InvalidOperationException($"Folders can be nested at most {FolderResolver.MaxDepth} levels deep.");

        var now = Now();
        var folder = new VaultFolder
        {
            Id = Guid.NewGuid().ToString("D"), Name = validName, ParentId = parent, CreatedAt = now, UpdatedAt = now,
        };
        _folders.Add(folder.Id, folder);
        return folder;
    }

    public VaultFolder RenameFolder(string id, string name)
    {
        var old = FindFolder(id) ?? throw new KeyNotFoundException($"Folder {id} not found.");
        var folder = old with { Name = VaultFolder.ValidateName(name), UpdatedAt = NextTimestamp(old.UpdatedAt) };
        _folders[folder.Id] = folder;
        return folder;
    }

    /// <summary>Перенести папку (<c>null</c>/"" — в корень). Нельзя в саму себя, в потомка и глубже MaxDepth.</summary>
    public VaultFolder MoveFolder(string id, string? newParentId)
    {
        var old = FindFolder(id) ?? throw new KeyNotFoundException($"Folder {id} not found.");
        var parent = (newParentId ?? "").ToLowerInvariant();
        var r = Resolve();
        RequireFolderOrRoot(parent, r);
        if (parent != "" && r.IsSelfOrDescendant(parent, old.Id))
            throw new InvalidOperationException("Cannot move a folder into itself or its descendant.");

        var subtreeHeight = r.Depths.Keys.Where(f => r.IsSelfOrDescendant(f, old.Id))
            .Max(f => r.Depths[f]) - r.Depths[old.Id] + 1;
        var parentDepth = parent == "" ? 0 : r.Depths[parent];
        if (parentDepth + subtreeHeight > FolderResolver.MaxDepth)
            throw new InvalidOperationException($"Folders can be nested at most {FolderResolver.MaxDepth} levels deep.");

        var folder = old with { ParentId = parent, UpdatedAt = NextTimestamp(old.UpdatedAt) };
        _folders[folder.Id] = folder;
        return folder;
    }

    /// <summary>
    /// Удаление папки = tombstone: name очищается, parentId сохраняется. Подпапки и записи не меняются —
    /// эффективно они переходят к ближайшему живому предку (§4.1). Записи никогда не удаляются.
    /// </summary>
    public void DeleteFolder(string id)
    {
        var old = FindFolder(id);
        if (old is null) return;
        _folders[old.Id] = old with { Name = "", Deleted = true, UpdatedAt = NextTimestamp(old.UpdatedAt) };
    }

    /// <summary>Эффективное дерево живых папок (§4.1); дети — по имени без учёта регистра, затем по id.</summary>
    public IReadOnlyList<FolderNode> FolderTree
    {
        get
        {
            var r = Resolve();
            var direct = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var e in Entries)
            {
                var f = r.FolderOf(e.FolderId);
                if (f != "") direct[f] = direct.GetValueOrDefault(f) + 1;
            }
            var children = r.Parents.GroupBy(p => p.Value, p => _folders[p.Key], StringComparer.Ordinal)
                .ToDictionary(g => g.Key, g => g.OrderBy(f => f.Name.ToLowerInvariant(), StringComparer.Ordinal)
                    .ThenBy(f => f.Id, StringComparer.Ordinal).ToList(), StringComparer.Ordinal);

            FolderNode Build(VaultFolder f)
            {
                var kids = children.TryGetValue(f.Id, out var list) ? list.Select(Build).ToList() : [];
                var own = direct.GetValueOrDefault(f.Id);
                return new FolderNode(f, r.Depths[f.Id], kids, own, own + kids.Sum(k => k.TotalEntryCount));
            }

            return children.TryGetValue("", out var roots) ? roots.Select(Build).ToList() : [];
        }
    }

    /// <summary>Путь к эффективной папке записи от корня: для «Работа › Разработка».</summary>
    public IReadOnlyList<VaultFolder> PathOf(string? folderId) =>
        Resolve().PathOf(folderId).Select(id => _folders[id]).ToList();

    // ---------------- служебное ----------------

    /// <summary>Заменить содержимое (после слияния или загрузки).</summary>
    internal void ReplaceAll(IEnumerable<VaultEntry> entries, IEnumerable<VaultFolder> folders)
    {
        _entries.Clear();
        foreach (var e in entries.Select(x => x.Normalized()))
            _entries[e.Id] = e;
        _folders.Clear();
        foreach (var f in folders.Select(x => x.Normalized()))
            _folders[f.Id] = f;
    }

    private void RequireFolderOrRoot(string folderId, ResolvedFolders? resolved = null)
    {
        if (folderId == "") return;
        if (!(resolved ?? Resolve()).IsLive(folderId)) throw new KeyNotFoundException($"Folder {folderId} not found.");
    }

    private static void ValidateTags(IEnumerable<string>? tags)
    {
        if (tags?.Any(t => (t ?? "").Trim().Length > VaultEntry.MaxTagLength) == true)
            throw new ArgumentException($"Tags must be at most {VaultEntry.MaxTagLength} characters.", nameof(tags));
    }

    private long Now() => _clock.GetUtcNow().ToUnixTimeMilliseconds();
    private long NextTimestamp(long oldUpdatedAt) => Math.Max(Now(), oldUpdatedAt + 1);

    internal static IReadOnlyList<VaultEntry> Sorted(IEnumerable<VaultEntry> entries) =>
        entries.OrderBy(e => e.CreatedAt).ThenBy(e => e.Id, StringComparer.Ordinal).ToList();

    internal static IReadOnlyList<VaultFolder> Sorted(IEnumerable<VaultFolder> folders) =>
        folders.OrderBy(f => f.CreatedAt).ThenBy(f => f.Id, StringComparer.Ordinal).ToList();

    // ---- сериализация полезной нагрузки ----

    private sealed class Payload
    {
        [JsonPropertyName("schema")] public int Schema { get; set; } = CurrentSchema;
        [JsonPropertyName("folders")] public List<VaultFolder>? Folders { get; set; } = [];
        [JsonPropertyName("entries")] public List<VaultEntry>? Entries { get; set; } = [];
    }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        // Пароли могут содержать любые символы; JSON сам по себе — внутри шифротекста.
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    internal byte[] ToUtf8Json() =>
        JsonSerializer.SerializeToUtf8Bytes(
            new Payload { Folders = AllFolders.ToList(), Entries = AllEntries.ToList() }, JsonOptions);

    internal static VaultData FromUtf8Json(byte[] json, TimeProvider? clock = null)
    {
        Payload? payload;
        try { payload = JsonSerializer.Deserialize<Payload>(json, JsonOptions); }
        // e.Message может цитировать расшифрованный текст — только позиция (SECURITY.md §8).
        catch (JsonException e)
        {
            throw new VaultFormatException(
                $"Invalid payload at {e.Path ?? "?"} (line {e.LineNumber}, byte {e.BytePositionInLine}).");
        }
        if (payload is null) throw new VaultFormatException("Empty payload.");
        if (payload.Schema != CurrentSchema) throw new VaultFormatException($"Unsupported schema {payload.Schema}.");

        var data = new VaultData(clock);
        data.ReplaceAll(payload.Entries ?? [], payload.Folders ?? []);
        return data;
    }
}
