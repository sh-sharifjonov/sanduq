using CommunityToolkit.Mvvm.ComponentModel;

namespace Sanduq.App.ViewModels;

/// <summary>Чип тега под деревом папок. Выбранные теги фильтруют список (пересечение).</summary>
public sealed partial class TagChipViewModel(VaultViewModel owner, string tag, int count, bool isSelected) : ObservableObject
{
    public VaultViewModel Owner { get; } = owner;
    public string Tag { get; } = tag;
    public int Count { get; } = count;
    public string Label => "#" + Tag;

    [ObservableProperty]
    private bool _isSelected = isSelected;
}
