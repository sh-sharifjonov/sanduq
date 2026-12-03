using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Подтверждение удаления записи (UI.md §4).</summary>
public sealed class ConfirmDeleteEntryViewModel(string entryId, string title, string message, IReadOnlyList<string>? entryIds = null)
{
    public string EntryId { get; } = entryId;
    /// <summary>Все удаляемые записи (при множественном выборе — несколько; иначе одна).</summary>
    public IReadOnlyList<string> EntryIds { get; } = entryIds ?? [entryId];
    public string EntryTitle { get; } = title;
    public string Message { get; } = message;
}

// Редактор записи: создание, правка, удаление. Правки идут через VaultData.Add/Update/Delete,
// затем IVaultSession.SaveAsync — как и остальные правки экрана.
public sealed partial class VaultViewModel
{
    /// <summary>Открытый редактор (правая панель вместо деталей); <c>null</c> — закрыт.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsEditorOpen))]
    private EntryEditorViewModel? _editor;

    [ObservableProperty]
    private ConfirmDeleteEntryViewModel? _pendingEntryDelete;

    public bool IsEditorOpen => Editor is not null;

    // Редактор — модальное окно (IDialogService): открывается и закрывается вместе со свойством Editor.
    partial void OnEditorChanged(EntryEditorViewModel? oldValue, EntryEditorViewModel? newValue)
    {
        if (newValue is null) _dialogs.CloseEntryEditor();
        else _dialogs.ShowEntryEditor(newValue);
    }

    /// <summary>Меню/панель «Генератор» и Ctrl/Cmd+G: окно-утилита, результат копируется в безопасный буфер.</summary>
    [RelayCommand]
    private void OpenGenerator()
    {
        if (_session.Current is not { IsLocked: false }) return;
        // Копирование — тот же путь, что и у паролей записей (ISecureClipboard + автоочистка + toast).
        var generator = new PasswordGeneratorViewModel(text => _ = _copy.CopyAsync(text));
        generator.RegenerateCommand.Execute(null);
        _dialogs.ShowGenerator(generator);
    }

    /// <summary>«+» на экране и Ctrl/Cmd+N: новая запись в текущей папке.</summary>
    [RelayCommand]
    private void NewEntry()
    {
        if (_session.Current is not { IsLocked: false }) return;
        OpenEditor(null, SelectedFolder?.Id ?? "");
    }

    /// <summary>Кнопка ✎ в деталях и Ctrl/Cmd+E: правка выбранной записи.</summary>
    [RelayCommand(CanExecute = nameof(CanActOnEntry))]
    private void EditEntry()
    {
        if (_session.Current is not { IsLocked: false } || SelectedEntry is null) return;
        var entry = Data.Find(SelectedEntry.Id);
        if (entry is null) return;
        OpenEditor(entry, Data.Resolve().FolderOf(entry.FolderId));
    }

    private void OpenEditor(VaultEntry? entry, string folderId)
    {
        ErrorMessage = null;
        Editor = new EntryEditorViewModel(this, entry, folderId, FolderChoices());
    }

    private List<EditorFolderChoice> FolderChoices()
    {
        var choices = new List<EditorFolderChoice> { new("", Strings.RootFolderName, 0) };
        foreach (var root in Folders)
            foreach (var n in root.SelfAndDescendants()) choices.Add(new EditorFolderChoice(n.Id, n.Name, n.Depth));
        return choices;
    }

    /// <summary>Esc / «Отмена»: закрыть редактор без сохранения.</summary>
    internal void CloseEditor() => Editor = null;

    /// <summary>
    /// «Сохранить» в редакторе. Название обязательно; ошибки ядра — сообщением в редакторе (форма остаётся
    /// открытой): тег длиннее 32 символов, неизвестная папка, запись удалили на другом устройстве.
    /// После сохранения экран перестраивается, запись выбрана.
    /// </summary>
    internal async Task SaveEditorAsync(EntryEditorViewModel editor)
    {
        if (!ReferenceEquals(editor, Editor) || _session.Current is not { IsLocked: false }) return;
        editor.ErrorMessage = null;
        if (!editor.Validate()) return;

        VaultEntry saved;
        try
        {
            var draft = editor.ToEntry();
            saved = editor.IsNew ? Data.Add(draft) : Data.Update(draft);
        }
        catch (ArgumentException)
        {
            editor.ErrorMessage = string.Format(CultureInfo.CurrentCulture, Strings.ErrorTagTooLong, VaultEntry.MaxTagLength);
            return;
        }
        catch (KeyNotFoundException)
        {
            // Add: неизвестная папка. Update: папка или сама запись пропали (синк).
            var entryGone = !editor.IsNew && Data.Find(editor.EntryId!) is null;
            editor.ErrorMessage = entryGone ? Strings.ErrorEntryGone : Strings.ErrorEditorFolderNotFound;
            Refresh();
            return;
        }
        catch (InvalidOperationException)
        {
            editor.ErrorMessage = Strings.ErrorEntryInvalid;
            return;
        }

        Editor = null;
        Refresh();
        SelectEntryById(saved.Id);
        await SaveSessionAsync();
    }

    /// <summary>Выделить запись; если фильтры (поиск, теги, папка) её скрывают — сбросить их.</summary>
    private void SelectEntryById(string id)
    {
        if (Entries.All(e => e.Id != id))
        {
            var folderId = Data.Find(id) is { } entry ? Data.Resolve().FolderOf(entry.FolderId) : "";
            if (_selectedTags.Count > 0) { _selectedTags.Clear(); RebuildTags(); }
            SearchQuery = "";
            OpenFolder(folderId);
        }
        SelectedEntry = Entries.FirstOrDefault(e => e.Id == id);
    }

    private async Task SaveSessionAsync()
    {
        try
        {
            await _session.SaveAsync();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            ErrorMessage = Strings.ErrorSaveFailed;   // правка в памяти остаётся; сохранится со следующей
        }
    }

    // ---------------- удаление ----------------

    /// <summary>🗑 в деталях / Del: сначала подтверждение (при множественном выборе — все выбранные).</summary>
    [RelayCommand(CanExecute = nameof(CanActOnEntry))]
    private void RequestDeleteEntry()
    {
        if (_session.Current is not { IsLocked: false } || SelectedEntry is not { } item) return;
        var selected = SelectedEntries;
        if (selected.Count > 1)
        {
            PendingEntryDelete = new ConfirmDeleteEntryViewModel(item.Id, item.Title,
                string.Format(CultureInfo.CurrentCulture, Strings.DeleteEntriesQuestion,
                    RussianPlural.Format(selected.Count, Strings.PluralEntries)),
                selected.Select(e => e.Id).ToList());
            return;
        }
        PendingEntryDelete = new ConfirmDeleteEntryViewModel(item.Id, item.Title,
            string.Format(CultureInfo.CurrentCulture, Strings.DeleteEntryQuestion, item.Title));
    }

    [RelayCommand]
    private async Task ConfirmDeleteEntryAsync()
    {
        var pending = PendingEntryDelete;
        if (pending is null) return;
        PendingEntryDelete = null;
        if (_session.Current is not { IsLocked: false }) return;
        ErrorMessage = null;
        foreach (var id in pending.EntryIds)
        {
            Data.Delete(id);   // уже удалённая (синком) — молча ничего
            if (Editor?.EntryId == id) Editor = null;
        }
        Refresh();
        await SaveSessionAsync();
    }

    [RelayCommand]
    private void CancelDeleteEntry() => PendingEntryDelete = null;
}
