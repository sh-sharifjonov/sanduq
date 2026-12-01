using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Сегмент кликабельного пути «Работа › Разработка» в деталях записи.</summary>
public sealed record PathSegmentViewModel(VaultViewModel Owner, string FolderId, string Name, bool IsLast);

/// <summary>Правая панель: детали выбранной записи. Пароль скрыт, пока не нажато «показать».</summary>
public sealed partial class EntryDetailsViewModel : ObservableObject
{
    /// <summary>Маска фиксированной длины: не раскрывает длину пароля.</summary>
    public const string PasswordMask = "••••••••••";

    private readonly string _password;

    internal EntryDetailsViewModel(VaultViewModel owner, VaultEntry entry, IReadOnlyList<VaultFolder> path, bool revealed)
    {
        Owner = owner;
        Id = entry.Id;
        Title = entry.Title;
        Username = entry.Username;
        Url = entry.Url;
        Notes = entry.Notes;
        Tags = entry.Tags.Select(t => "#" + t).ToList();
        _password = entry.Password;
        Path = path.Select((f, i) => new PathSegmentViewModel(owner, f.Id, f.Name, i == path.Count - 1)).ToList();
        FolderText = path.Count == 0 ? "" : string.Join(" › ", path.Select(f => f.Name));
        CreatedText = FormatTime(entry.CreatedAt);
        UpdatedText = FormatTime(entry.UpdatedAt);
        _isPasswordRevealed = revealed;
    }

    public VaultViewModel Owner { get; }
    public string Id { get; }
    public string Title { get; }
    public string Initial => Title.Trim() is { Length: > 0 } t ? char.ToUpperInvariant(t[0]).ToString() : "?";
    public string Username { get; }
    public string Url { get; }
    public string Notes { get; }
    public IReadOnlyList<string> Tags { get; }
    public IReadOnlyList<PathSegmentViewModel> Path { get; }
    public bool HasPath => Path.Count > 0;
    public bool HasUsername => Username.Length > 0;
    public bool HasPassword => _password.Length > 0;
    public bool HasUrl => Url.Length > 0;
    public bool HasNotes => Notes.Length > 0;
    public bool HasTags => Tags.Count > 0;
    public string FolderText { get; }
    public string CreatedText { get; }
    public string UpdatedText { get; }

    private static string FormatTime(long unixMs) =>
        DateTimeOffset.FromUnixTimeMilliseconds(unixMs).ToLocalTime().ToString("dd.MM.yyyy HH:mm", CultureInfo.InvariantCulture);

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(PasswordDisplay))]
    private bool _isPasswordRevealed;

    public string PasswordDisplay => IsPasswordRevealed ? _password : PasswordMask;

    internal string Password => _password;

    [RelayCommand]
    private void TogglePassword() => IsPasswordRevealed = !IsPasswordRevealed;
}
