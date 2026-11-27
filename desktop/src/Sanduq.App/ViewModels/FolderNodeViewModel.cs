using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using Sanduq.Core.Model;

namespace Sanduq.App.ViewModels;

/// <summary>Узел дерева папок главного экрана (UI.md §2 «Папки и теги»).</summary>
public sealed partial class FolderNodeViewModel : ObservableObject
{
    internal FolderNodeViewModel(VaultViewModel owner, FolderNode node, FolderNodeViewModel? parent, bool expanded)
    {
        Owner = owner;
        Parent = parent;
        Id = node.Folder.Id;
        Name = node.Folder.Name;
        Depth = node.Depth;
        EntryCount = node.EntryCount;
        TotalEntryCount = node.TotalEntryCount;
        _isExpanded = expanded;
        _editName = Name;
    }

    /// <summary>Экран-владелец: команды контекстного меню привязываются через него.</summary>
    public VaultViewModel Owner { get; }
    public FolderNodeViewModel? Parent { get; }
    public string Id { get; }
    public string Name { get; }
    /// <summary>Уровень: 1 — папка в корне.</summary>
    public int Depth { get; }
    /// <summary>Записи непосредственно в папке.</summary>
    public int EntryCount { get; }
    /// <summary>Записи вместе с подпапками — число в дереве.</summary>
    public int TotalEntryCount { get; }
    public ObservableCollection<FolderNodeViewModel> Children { get; } = [];

    /// <summary>Высота поддерева (сама папка = 1) — для проверки глубины при переносе.</summary>
    public int Height => 1 + (Children.Count == 0 ? 0 : Children.Max(c => c.Height));

    [ObservableProperty]
    private bool _isExpanded;

    /// <summary>Режим переименования прямо в дереве (двойной клик / F2).</summary>
    [ObservableProperty]
    private bool _isEditing;

    [ObservableProperty]
    private string _editName;

    partial void OnIsExpandedChanged(bool value) => Owner.SetExpanded(Id, value);

    internal IEnumerable<FolderNodeViewModel> SelfAndDescendants()
    {
        yield return this;
        foreach (var c in Children)
            foreach (var d in c.SelfAndDescendants()) yield return d;
    }
}
