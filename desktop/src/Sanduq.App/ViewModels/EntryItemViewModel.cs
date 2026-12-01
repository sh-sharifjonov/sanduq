using System.Globalization;
using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Строка таблицы записей. Пароля не содержит — только маска.</summary>
public sealed class EntryItemViewModel(VaultViewModel owner, VaultEntry entry, string folderPath, bool showPath, bool isAlternate = false)
{
    /// <summary>Чётная по счёту строка — полосатый фон таблицы (токен <c>RowAltBrush</c>).</summary>
    public bool IsAlternate { get; } = isAlternate;

    public VaultViewModel Owner { get; } = owner;
    public string Id { get; } = entry.Id;
    public string Title { get; } = entry.Title;
    public string Username { get; } = entry.Username;
    /// <summary>Пароль в таблице не показывается никогда, даже в памяти вида.</summary>
    public string PasswordMask { get; } = "••••••••";
    public string Url { get; } = entry.Url;
    /// <summary>Локальная дата изменения — колонка «Изменено».</summary>
    public string ModifiedAt { get; } = DateTimeOffset.FromUnixTimeMilliseconds(entry.UpdatedAt).ToLocalTime()
        .ToString("d", CultureInfo.CurrentCulture);
    /// <summary>Буква-аватар.</summary>
    public string Initial { get; } = entry.Title.Trim() is { Length: > 0 } t ? char.ToUpperInvariant(t[0]).ToString() : "?";
    /// <summary>«Работа › Разработка» или "" для корня.</summary>
    public string FolderPath { get; } = folderPath;
    /// <summary>Путь показывается серым в результатах поиска.</summary>
    public bool ShowFolderPath { get; } = showPath && folderPath.Length > 0;
}
