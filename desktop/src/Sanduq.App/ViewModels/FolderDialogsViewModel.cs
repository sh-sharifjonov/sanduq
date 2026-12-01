using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace Sanduq.App.ViewModels;

/// <summary>Что перетаскивается/переносится: папка или запись.</summary>
public enum DragKind { Folder, Entry }

/// <summary>Содержимое drag & drop внутри окна. Кодируется строкой «folder:&lt;id&gt;» / «entry:&lt;id&gt;».</summary>
public sealed record DragPayload(DragKind Kind, string Id)
{
    public string Encode() => (Kind == DragKind.Folder ? "folder:" : "entry:") + Id;

    public static DragPayload? TryDecode(string? text)
    {
        if (text is null) return null;
        if (text.StartsWith("folder:", StringComparison.Ordinal) && text.Length > 7) return new(DragKind.Folder, text[7..]);
        if (text.StartsWith("entry:", StringComparison.Ordinal) && text.Length > 6) return new(DragKind.Entry, text[6..]);
        return null;
    }
}

/// <summary>Подтверждение удаления папки (UI.md §2): записи не удаляются, а переходят к предку.</summary>
public sealed class ConfirmDeleteFolderViewModel(string folderId, string folderName, string message)
{
    public string FolderId { get; } = folderId;
    public string FolderName { get; } = folderName;
    public string Message { get; } = message;
}

/// <summary>Вариант в диалоге «Переместить в…»: корень или папка с отступом по уровню.</summary>
public sealed class MoveTargetViewModel(string folderId, string name, int depth, bool isEnabled)
{
    /// <summary>"" — корень хранилища.</summary>
    public string FolderId { get; } = folderId;
    public string Name { get; } = name;
    public int Depth { get; } = depth;
    public Avalonia.Thickness Indent => new(Depth * 16, 0, 0, 0);
    /// <summary>Нельзя: сама папка, её потомки, текущее место или превышение глубины.</summary>
    public bool IsEnabled { get; } = isEnabled;
}

/// <summary>Диалог «Переместить в…» с деревом папок.</summary>
public sealed partial class MoveToDialogViewModel : ObservableObject
{
    internal MoveToDialogViewModel(DragPayload item, string title, IReadOnlyList<MoveTargetViewModel> targets,
        IReadOnlyList<string>? entryIds = null)
    {
        Item = item;
        EntryIds = entryIds;
        Title = title;
        Targets = targets;
    }

    public DragPayload Item { get; }

    /// <summary>Несколько записей, переносимых разом (множественный выбор); иначе <c>null</c>.</summary>
    public IReadOnlyList<string>? EntryIds { get; }
    public string Title { get; }
    public IReadOnlyList<MoveTargetViewModel> Targets { get; }

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(CanConfirm))]
    private MoveTargetViewModel? _selected;

    public bool CanConfirm => Selected is { IsEnabled: true };
}
