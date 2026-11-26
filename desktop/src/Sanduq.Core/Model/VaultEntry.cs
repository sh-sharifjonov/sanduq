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
    [JsonPropertyName("notes")] public string Notes { get; init; } = "";
    [JsonPropertyName("tags")] public IReadOnlyList<string> Tags { get; init; } = [];
    [JsonPropertyName("createdAt")] public long CreatedAt { get; init; }
    [JsonPropertyName("updatedAt")] public long UpdatedAt { get; init; }
    [JsonPropertyName("deleted")] public bool Deleted { get; init; }

    /// <summary>Ключ для разрешения ничьей при слиянии (раздел 5, п. 4).</summary>
    internal string TieBreakKey => string.Join('\u0000', Title, Username, Password, Url, Notes);

    /// <summary>JSON может прийти с null-ами от чужого клиента — приводим к инвариантам.</summary>
    internal VaultEntry Normalized() => this with
    {
        Id = (Id ?? "").ToLowerInvariant(),
        Title = Title ?? "", Username = Username ?? "", Password = Password ?? "",
        Url = Url ?? "", Notes = Notes ?? "", Tags = Tags ?? [],
    };
}
