using System.Text.Json.Serialization;

namespace Sanduq.Core.Model;

/// <summary>Папка (VAULT_FORMAT.md, §4.1). Неизменяемая: правки — через <see cref="VaultData"/>.</summary>
public sealed record VaultFolder
{
    public const int MaxNameLength = 64;

    [JsonPropertyName("id")] public string Id { get; init; } = "";
    [JsonPropertyName("name")] public string Name { get; init; } = "";
    /// <summary>Id родителя или "" (корень). Как записано в файле — эффективный родитель см. <see cref="FolderResolver"/>.</summary>
    [JsonPropertyName("parentId")] public string ParentId { get; init; } = "";
    [JsonPropertyName("createdAt")] public long CreatedAt { get; init; }
    [JsonPropertyName("updatedAt")] public long UpdatedAt { get; init; }
    [JsonPropertyName("deleted")] public bool Deleted { get; init; }

    /// <summary>Ключ ничьей при слиянии (§5.2).</summary>
    internal string TieBreakKey => string.Join('\u0000', Name, ParentId);

    internal VaultFolder Normalized() => this with
    {
        Id = (Id ?? "").ToLowerInvariant(),
        Name = Name ?? "",
        ParentId = (ParentId ?? "").ToLowerInvariant(),
    };

    /// <summary>Проверка имени для создания/переименования: обрезка краёв, 1–64 символа, без «/».</summary>
    public static string ValidateName(string? name)
    {
        var n = (name ?? "").Trim();
        if (n.Length is 0 or > MaxNameLength)
            throw new ArgumentException($"Folder name must be 1–{MaxNameLength} characters.", nameof(name));
        if (n.Contains('/'))
            throw new ArgumentException("Folder name must not contain '/'.", nameof(name));
        return n;
    }
}

/// <summary>Узел эффективного дерева папок.</summary>
/// <param name="Depth">Уровень: 1 — папка в корне, максимум <see cref="FolderResolver.MaxDepth"/>.</param>
/// <param name="EntryCount">Живые записи непосредственно в папке.</param>
/// <param name="TotalEntryCount">Живые записи в папке и во всех подпапках.</param>
public sealed record FolderNode(
    VaultFolder Folder, int Depth, IReadOnlyList<FolderNode> Children, int EntryCount, int TotalEntryCount);
