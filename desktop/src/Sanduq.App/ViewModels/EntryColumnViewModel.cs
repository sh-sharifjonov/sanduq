using CommunityToolkit.Mvvm.ComponentModel;
using Sanduq.App.Services;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Колонка таблицы записей (UI.md §2): видимость и ширина настраиваются и сохраняются локально
/// (<see cref="AppSettings.EntryColumns"/>). Заголовок несёт стрелку сортировки.
/// </summary>
public sealed partial class EntryColumnViewModel : ObservableObject
{
    private readonly Action _changed;

    internal EntryColumnViewModel(string key, string label, EntrySortColumn? sort, bool visible, double width, Action changed)
    {
        Key = key;
        Label = label;
        Sort = sort;
        _header = label;
        _isVisible = visible;
        _width = width;
        _changed = changed;
    }

    public string Key { get; }

    /// <summary>Название колонки без стрелки (пункт меню «Вид → Колонки»).</summary>
    public string Label { get; }

    /// <summary>Колонка сортировки; <c>null</c> — по этой колонке сортировать нельзя («Пароль»).</summary>
    public EntrySortColumn? Sort { get; }

    /// <summary>«Название» скрыть нельзя: без него строка теряет смысл.</summary>
    public bool CanHide => Key != EntryColumnKeys.Title;

    [ObservableProperty]
    private string _header;

    [ObservableProperty]
    private bool _isVisible;

    [ObservableProperty]
    private double _width;

    partial void OnIsVisibleChanged(bool value)
    {
        if (!value && !CanHide) { IsVisible = true; return; }
        _changed();
    }

    partial void OnWidthChanged(double value)
    {
        var clamped = Math.Clamp(value, EntryColumnKeys.MinWidth, EntryColumnKeys.MaxWidth);
        if (clamped != value) Width = clamped;
    }

    /// <summary>Сообщить, что набор или ширины изменились (сохранить в настройки): по окончании перетаскивания границы.</summary>
    internal void RaiseChanged() => _changed();
}
