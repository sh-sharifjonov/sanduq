using System.Text.Json.Serialization;

namespace Sanduq.Core.Model;

/// <summary>Одна запись хранилища (VAULT_FORMAT.md, раздел 4). Неизменяемая: правки — через `with`.</summary>
public sealed record VaultEntry
{
    [JsonPropertyName("id")] public string Id { get; init; } = Guid.NewGuid().ToString("D");
    [JsonPropertyName("title")] public string Title { get; init; } = "";
    [JsonPropertyName("username")] public string Username { get; init; } = "";
    [JsonPropertyName("password")] public string Password { get; init; } = "";
    [JsonPropertyName("url")] public string Url { get; init; } = "";
    /// <summary>Id папки или "" (корень). Как записано в файле — эффективная папка см. <see cref="FolderResolver"/>.</summary>
    [JsonPropertyName("folderId")] public string FolderId { get; init; } = "";
    [JsonPropertyName("notes")] public string Notes { get; init; } = "";
    [JsonPropertyName("tags")] public IReadOnlyList<string> Tags { get; init; } = [];
    [JsonPropertyName("createdAt")] public long CreatedAt { get; init; }
    [JsonPropertyName("updatedAt")] public long UpdatedAt { get; init; }
    [JsonPropertyName("deleted")] public bool Deleted { get; init; }

    /// <summary>Равенство по значению, включая теги поэлементно (по умолчанию record сравнивает список по ссылке).</summary>
    public bool Equals(VaultEntry? other) =>
        other is not null && Id == other.Id && Title == other.Title && Username == other.Username
        && Password == other.Password && Url == other.Url && FolderId == other.FolderId && Notes == other.Notes
        && CreatedAt == other.CreatedAt && UpdatedAt == other.UpdatedAt && Deleted == other.Deleted
        && (Tags ?? []).SequenceEqual(other.Tags ?? []);

    public override int GetHashCode() => HashCode.Combine(Id, Title, UpdatedAt, Deleted, FolderId);

    /// <summary>
    /// ToString() не раскрывает секреты (SECURITY.md): <see cref="Password"/> и <see cref="Notes"/> всегда
    /// выводятся маской <see cref="SecretMask"/> — ни значения, ни длины, ни пустоты. Попадает в логи, исключения, сообщения xUnit, отладчик.
    /// </summary>
    private bool PrintMembers(System.Text.StringBuilder builder)
    {
        builder.Append("Id = ").Append(Id)
            .Append(", Title = ").Append(Title)
            .Append(", Username = ").Append(Username)
            .Append(", Password = ").Append(Mask(Password))
            .Append(", Url = ").Append(Url)
            .Append(", FolderId = ").Append(FolderId)
            .Append(", Notes = ").Append(Mask(Notes))
            .Append(", Tags = [").Append(string.Join(", ", Tags ?? [])).Append(']')
            .Append(", CreatedAt = ").Append(CreatedAt)
            .Append(", UpdatedAt = ").Append(UpdatedAt)
            .Append(", Deleted = ").Append(Deleted);
        return true;
    }

    internal const string SecretMask = "***";
    private static string Mask(string? _) => SecretMask;

    /// <summary>Ключ для разрешения ничьей при слиянии (раздел 5, п. 4).</summary>
    internal string TieBreakKey => string.Join('\u0000', Title, Username, Password, Url, Notes, FolderId);

    /// <summary>JSON может прийти с null-ами от чужого клиента — приводим к инвариантам.</summary>
    internal VaultEntry Normalized() => this with
    {
        Id = (Id ?? "").ToLowerInvariant(),
        Title = Title ?? "", Username = Username ?? "", Password = Password ?? "",
        Url = Url ?? "", Notes = Notes ?? "", Tags = NormalizeTags(Tags),
        FolderId = (FolderId ?? "").ToLowerInvariant(),
    };

    public const int MaxTagLength = 32;

    /// <summary>
    /// Нормализация тегов (§4.1): trim, нижний регистр (invariant), без пустых, длиннее
    /// <see cref="MaxTagLength"/> и дублей; порядок первого вхождения сохраняется.
    /// </summary>
    public static IReadOnlyList<string> NormalizeTags(IEnumerable<string?>? tags)
    {
        if (tags is null) return [];
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<string>();
        foreach (var raw in tags)
        {
            var t = (raw ?? "").Trim().ToLowerInvariant();
            if (t.Length is > 0 and <= MaxTagLength && seen.Add(t)) result.Add(t);
        }
        return result;
    }
}
