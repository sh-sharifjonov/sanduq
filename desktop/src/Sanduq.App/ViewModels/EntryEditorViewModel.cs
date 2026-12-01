using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Папка в списке выбора редактора: "" — корень.</summary>
public sealed record EditorFolderChoice(string Id, string Name, int Depth)
{
    public Avalonia.Thickness Indent => new(Depth * 16, 0, 0, 0);
}

/// <summary>
/// Редактор записи в правой панели (UI.md §2, п. 5). Только состояние формы и проверка названия;
/// запись в хранилище и сохранение — <see cref="VaultViewModel"/> (через <c>VaultData</c> и <c>IVaultSession.SaveAsync</c>).
/// Содержимое полей (пароль, заметки) не логируется.
/// </summary>
public sealed partial class EntryEditorViewModel : ObservableObject
{
    private readonly VaultViewModel _owner;

    internal EntryEditorViewModel(
        VaultViewModel owner, VaultEntry? entry, string folderId, IReadOnlyList<EditorFolderChoice> folders)
    {
        _owner = owner;
        EntryId = entry?.Id;
        Folders = folders;
        _title = entry?.Title ?? "";
        _username = entry?.Username ?? "";
        _password = entry?.Password ?? "";
        _url = entry?.Url ?? "";
        _notes = entry?.Notes ?? "";
        foreach (var tag in entry?.Tags ?? []) Tags.Add(tag);
        _selectedFolder = folders.FirstOrDefault(f => f.Id == folderId) ?? folders[0];
        Generator = new PasswordGeneratorViewModel(UseGenerated);
        if (IsNew) GenerateInitialPassword();
    }

    /// <summary>Id редактируемой записи; <c>null</c> — новая.</summary>
    public string? EntryId { get; }
    public bool IsNew => EntryId is null;
    public string Header => IsNew ? Strings.EditorTitleNew : Strings.EditorTitleEdit;

    public IReadOnlyList<EditorFolderChoice> Folders { get; }
    public ObservableCollection<string> Tags { get; } = [];
    public PasswordGeneratorViewModel Generator { get; }

    [ObservableProperty] private string _title;
    [ObservableProperty] private string _username;
    [ObservableProperty] private string _password;
    [ObservableProperty] private string _url;
    [ObservableProperty] private string _notes;
    [ObservableProperty] private EditorFolderChoice _selectedFolder;
    [ObservableProperty] private string _tagInput = "";

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(PasswordRevealChar), nameof(RevealTooltip))]
    private bool _isPasswordVisible;

    [ObservableProperty] private bool _isGeneratorOpen;

    /// <summary>Ошибка поля «Название» (пустое).</summary>
    [ObservableProperty] private string? _titleError;

    /// <summary>Ошибка ядра или сохранения: тег длиннее 32 символов, папка не найдена.</summary>
    [ObservableProperty] private string? _errorMessage;

    /// <summary>Маска пароля для <c>TextBox.PasswordChar</c>: <c>'\0'</c> — показан.</summary>
    public char PasswordRevealChar => IsPasswordVisible ? '\0' : '•';
    public string RevealTooltip => IsPasswordVisible ? Strings.HidePassword : Strings.ShowPassword;

    partial void OnTitleChanged(string value)
    {
        if (TitleError is not null && !string.IsNullOrWhiteSpace(value)) TitleError = null;
    }

    partial void OnTagInputChanged(string value)
    {
        if (value.Contains(',')) AddTag();   // запятая завершает тег
    }

    partial void OnIsGeneratorOpenChanged(bool value)
    {
        if (value) Generator.RegenerateCommand.Execute(null);
        else Generator.Reset();
    }

    /// <summary>Новая запись сразу получает сгенерированный пароль (по умолчанию: 20 символов, все наборы).</summary>
    private void GenerateInitialPassword()
    {
        Generator.RegenerateCommand.Execute(null);
        if (Generator.HasPassword) Password = Generator.Generated;
        Generator.Reset();
    }

    /// <summary>Окно закрыто пользователем (крестик): если редактор ещё открыт — это «Отмена».</summary>
    internal void NotifyDialogClosed()
    {
        if (ReferenceEquals(_owner.Editor, this)) _owner.CloseEditor();
    }

    [RelayCommand]
    private void ToggleReveal() => IsPasswordVisible = !IsPasswordVisible;

    [RelayCommand]
    private void ToggleGenerator() => IsGeneratorOpen = !IsGeneratorOpen;

    private void UseGenerated(string password)
    {
        Password = password;
        IsGeneratorOpen = false;
    }

    /// <summary>Enter / запятая в поле тегов. Длина проверяется сразу — тег длиннее 32 символов не принимается.</summary>
    [RelayCommand]
    private void AddTag()
    {
        var parts = TagInput.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var rest = new List<string>();
        foreach (var raw in parts)
        {
            var tag = raw.ToLowerInvariant();
            if (tag.Length > VaultEntry.MaxTagLength)
            {
                rest.Add(raw);   // остаётся в поле, чтобы пользователь его сократил
                ErrorMessage = string.Format(System.Globalization.CultureInfo.CurrentCulture,
                    Strings.ErrorTagTooLong, VaultEntry.MaxTagLength);
                continue;
            }
            if (!Tags.Contains(tag, StringComparer.Ordinal)) Tags.Add(tag);
        }
        if (rest.Count == 0) ErrorMessage = null;
        TagInput = string.Join(", ", rest);
    }

    [RelayCommand]
    private void RemoveTag(string? tag)
    {
        if (tag is not null) Tags.Remove(tag);
    }

    [RelayCommand]
    private Task SaveAsync() => _owner.SaveEditorAsync(this);

    [RelayCommand]
    private void Cancel() => _owner.CloseEditor();

    /// <summary>Название обязательно. Возвращает <c>false</c> и выставляет <see cref="TitleError"/>.</summary>
    internal bool Validate()
    {
        if (string.IsNullOrWhiteSpace(Title))
        {
            TitleError = Strings.ErrorTitleRequired;
            return false;
        }
        TitleError = null;
        return true;
    }

    /// <summary>Запись из формы; несохранённый ввод в поле тегов считается введённым тегом.</summary>
    internal VaultEntry ToEntry()
    {
        var pending = TagInput.Trim();
        var tags = pending.Length > 0 ? Tags.Append(pending).ToList() : Tags.ToList();
        return new VaultEntry
        {
            Id = EntryId ?? Guid.NewGuid().ToString("D"),
            Title = Title.Trim(),
            Username = Username,
            Password = Password,
            Url = Url.Trim(),
            Notes = Notes,
            FolderId = SelectedFolder.Id,
            Tags = tags,
        };
    }
}
