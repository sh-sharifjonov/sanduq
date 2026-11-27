using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Строка списка записей. Пароля не содержит — только то, что видно в списке.</summary>
public sealed class EntryItemViewModel(VaultViewModel owner, VaultEntry entry, string folderPath, bool showPath)
{
    public VaultViewModel Owner { get; } = owner;
    public string Id { get; } = entry.Id;
    public string Title { get; } = entry.Title;
    public string Username { get; } = entry.Username;
    /// <summary>Буква-аватар.</summary>
    public string Initial { get; } = entry.Title.Trim() is { Length: > 0 } t ? char.ToUpperInvariant(t[0]).ToString() : "?";
    /// <summary>«Работа › Разработка» или "" для корня.</summary>
    public string FolderPath { get; } = folderPath;
    /// <summary>Путь показывается серым в результатах поиска.</summary>
    public bool ShowFolderPath { get; } = showPath && folderPath.Length > 0;
}
