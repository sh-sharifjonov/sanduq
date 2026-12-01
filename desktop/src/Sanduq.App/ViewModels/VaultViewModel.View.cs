using System.Collections.ObjectModel;
using System.Globalization;
using System.Reflection;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;

namespace Sanduq.App.ViewModels;

// Главное окно: колонки таблицы, множественный выбор, меню «Вид» (тема, колонки, панель просмотра) и «Справка».
public sealed partial class VaultViewModel
{
    private readonly ISettingsService _settings;
    private readonly IThemeService _themeService;
    private IReadOnlyList<EntryItemViewModel> _multiSelection = [];
    private bool _loadingColumns;

    // ---------------- колонки таблицы ----------------

    /// <summary>Колонки слева направо (все, включая скрытые): порядок фиксирован, видимость и ширина — из настроек.</summary>
    public ObservableCollection<EntryColumnViewModel> Columns { get; } = [];

    public EntryColumnViewModel TitleColumn => ColumnByKey(EntryColumnKeys.Title);
    public EntryColumnViewModel UsernameColumn => ColumnByKey(EntryColumnKeys.Username);
    public EntryColumnViewModel PasswordColumn => ColumnByKey(EntryColumnKeys.Password);
    public EntryColumnViewModel UrlColumn => ColumnByKey(EntryColumnKeys.Url);
    public EntryColumnViewModel UpdatedColumn => ColumnByKey(EntryColumnKeys.Updated);

    private EntryColumnViewModel ColumnByKey(string key) => Columns.First(c => c.Key == key);

    private void InitializeColumns()
    {
        _loadingColumns = true;
        foreach (var s in EntryColumnKeys.Resolve(_settings.Current.Normalize().EntryColumns))
            Columns.Add(new EntryColumnViewModel(s.Key, ColumnLabel(s.Key), ColumnSort(s.Key), s.Visible, s.Width, OnColumnChanged));
        _loadingColumns = false;
        RefreshColumnHeaders();
    }

    private static string ColumnLabel(string key) => key switch
    {
        EntryColumnKeys.Title => Strings.ColumnTitle,
        EntryColumnKeys.Username => Strings.ColumnUsername,
        EntryColumnKeys.Password => Strings.ColumnPassword,
        EntryColumnKeys.Url => Strings.ColumnUrl,
        _ => Strings.ColumnUpdated,
    };

    private static EntrySortColumn? ColumnSort(string key) => key switch
    {
        EntryColumnKeys.Title => EntrySortColumn.Title,
        EntryColumnKeys.Username => EntrySortColumn.Username,
        EntryColumnKeys.Url => EntrySortColumn.Url,
        EntryColumnKeys.Updated => EntrySortColumn.Updated,
        _ => null,
    };

    private void RefreshColumnHeaders()
    {
        foreach (var c in Columns)
            c.Header = c.Sort is { } sort ? ColumnHeader(c.Label, sort) : c.Label;
    }

    private void OnColumnChanged()
    {
        if (!_loadingColumns) _ = SaveColumnsAsync();
    }

    /// <summary>Записать набор и ширины колонок в локальные настройки (<c>settings.json</c>). Ошибка записи не мешает работе.</summary>
    public async Task SaveColumnsAsync()
    {
        var columns = Columns.Select(c => new EntryColumnSetting(c.Key, c.IsVisible, c.Width)).ToList();
        try { await _settings.SaveAsync(_settings.Current with { EntryColumns = columns }); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* настройки вида — не критично */ }
    }

    // ---------------- множественный выбор ----------------

    /// <summary>Выбранные строки таблицы (Ctrl/Shift+клик); пусто, если ничего не выбрано.</summary>
    public IReadOnlyList<EntryItemViewModel> SelectedEntries =>
        _multiSelection.Count > 0 ? _multiSelection : SelectedEntry is null ? [] : [SelectedEntry];

    /// <summary>Выбрано больше одной строки: деталь не показывается, команды переноса и удаления действуют на все.</summary>
    public bool HasMultiSelection => _multiSelection.Count > 1;

    /// <summary>«Выбрано: N записей» — вместо деталей при множественном выборе.</summary>
    public string SelectionSummary => HasMultiSelection
        ? string.Format(CultureInfo.CurrentCulture, Strings.SelectedEntriesSummary,
            RussianPlural.Format(_multiSelection.Count, Strings.PluralEntries))
        : "";

    /// <summary>Текст вместо деталей: подсказка или итог множественного выбора.</summary>
    public string NoSelectionText => HasMultiSelection ? SelectionSummary : Strings.NoSelection;

    /// <summary>Таблица сообщает текущий выбор (первая строка остаётся <see cref="SelectedEntry"/>).</summary>
    public void UpdateSelection(IReadOnlyList<EntryItemViewModel> selected)
    {
        _multiSelection = selected.Where(Entries.Contains).ToList();
        OnPropertyChanged(nameof(SelectedEntries));
        OnPropertyChanged(nameof(HasMultiSelection));
        OnPropertyChanged(nameof(SelectionSummary));
        OnPropertyChanged(nameof(NoSelectionText));
        if (!_rebuilding) RebuildDetails();
    }

    // ---------------- Вид ----------------

    public bool IsThemeLight => _themeService.Applied == AppTheme.Light;
    public bool IsThemeDark => _themeService.Applied == AppTheme.Dark;
    public bool IsThemeSystem => _themeService.Applied == AppTheme.System;

    /// <summary>«Вид → Тема»: применяется сразу, без перезапуска, и запоминается в настройках.</summary>
    [RelayCommand]
    private async Task SetThemeAsync(AppTheme theme)
    {
        _themeService.Apply(theme);
        OnPropertyChanged(nameof(IsThemeLight));
        OnPropertyChanged(nameof(IsThemeDark));
        OnPropertyChanged(nameof(IsThemeSystem));
        try { await _settings.SaveAsync(_settings.Current with { Theme = theme }); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { /* применилась, но не запомнилась */ }
    }

    // ---------------- Справка ----------------

    [ObservableProperty]
    private bool _isAboutOpen;

    /// <summary>Версия приложения для «О программе».</summary>
    public string VersionText => string.Format(CultureInfo.CurrentCulture, Strings.AboutVersion, AppVersion);

    internal static string AppVersion =>
        typeof(VaultViewModel).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            .Split('+')[0] ?? typeof(VaultViewModel).Assembly.GetName().Version?.ToString(3) ?? "?";

    [RelayCommand]
    private void ShowAbout() => IsAboutOpen = true;

    [RelayCommand]
    private void CloseAbout() => IsAboutOpen = false;
}
