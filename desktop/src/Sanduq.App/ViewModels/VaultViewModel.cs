using System.Collections.ObjectModel;
using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.Services.Clipboard;
using Sanduq.Core.Model;
using Sanduq.Platform;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Главный экран после разблокировки (UI.md §2): слева дерево папок и теги, в центре список, справа детали.
/// Все правки идут через <see cref="VaultData"/> открытого хранилища, затем <see cref="IVaultSession.SaveAsync"/>.
/// Внизу — строка статуса синка (<see cref="StatusBar"/>) и toast копирования (<see cref="Toast"/>); слияние синком
/// (<see cref="ISyncService.VaultChanged"/>) перестраивает экран с сохранением выбора.
/// </summary>
public sealed partial class VaultViewModel : ViewModelBase
{
    /// <summary>Сколько тегов видно до «ещё».</summary>
    public const int TopTagCount = 10;

    private const string PathSeparator = " › ";

    private readonly IVaultSession _session;
    private readonly ISecretCopyService _copy;
    private readonly IVaultLocker _locker;
    private readonly ISyncService _sync;
    private readonly IDialogService _dialogs;
    private readonly IUrlLauncher _urls;
    private readonly bool _usesNativeMenuBar;

    private readonly HashSet<string> _expanded = new(StringComparer.Ordinal);
    private readonly HashSet<string> _selectedTags = new(StringComparer.Ordinal);
    private readonly Dictionary<string, FolderNodeViewModel> _nodes = new(StringComparer.Ordinal);
    private bool _rebuilding;

    public VaultViewModel(
        IVaultSession session,
        ISecretCopyService copy,
        IVaultLocker locker,
        ISyncService sync,
        IUrlLauncher urls,
        AppShellInfo shell,
        StatusBarViewModel statusBar,
        ToastViewModel toast,
        IDialogService dialogs,
        ISettingsService settings,
        IThemeService theme)
    {
        _settings = settings;
        _themeService = theme;
        InitializeColumns();
        _session = session;
        _copy = copy;
        _locker = locker;
        _sync = sync;
        _dialogs = dialogs;
        _urls = urls;
        _usesNativeMenuBar = shell.UsesNativeMenuBar;
        StatusBar = statusBar;
        Toast = toast;
        _statusBarContent = statusBar;
    }

    private VaultData Data => _session.Current?.Data ?? throw new InvalidOperationException("The vault is locked.");

    /// <summary><c>false</c> на macOS: меню там системное, строка меню в окне не нужна.</summary>
    public bool ShowInWindowMenu => !_usesNativeMenuBar;

    // ---------------- состояние ----------------

    public ObservableCollection<FolderNodeViewModel> Folders { get; } = [];
    public ObservableCollection<TagChipViewModel> VisibleTags { get; } = [];
    public ObservableCollection<EntryItemViewModel> Entries { get; } = [];

    /// <summary>Выбранные теги (фильтр — пересечение).</summary>
    public IReadOnlyCollection<string> SelectedTags => _selectedTags;

    [ObservableProperty]
    private int _allEntriesCount;

    /// <summary>Выбранная папка; <c>null</c> — «Все записи».</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsAllEntriesSelected), nameof(ListTitle))]
    private FolderNodeViewModel? _selectedFolder;

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsSearching), nameof(ListTitle))]
    private string _searchQuery = "";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(EditEntryCommand), nameof(RequestDeleteEntryCommand),
        nameof(RequestMoveEntryCommand), nameof(CopyPasswordCommand), nameof(CopyUsernameCommand),
        nameof(CopyUrlCommand), nameof(OpenUrlCommand))]
    private EntryItemViewModel? _selectedEntry;

    [ObservableProperty]
    private EntryDetailsViewModel? _details;

    [ObservableProperty]
    private bool _showAllTags;

    [ObservableProperty]
    private bool _hasMoreTags;

    [ObservableProperty]
    private bool _hasTags;

    [ObservableProperty]
    private bool _isListEmpty = true;

    /// <summary>Колонка сортировки таблицы; повторный клик по той же колонке меняет направление.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(TitleHeader), nameof(UsernameHeader), nameof(UrlHeader), nameof(UpdatedHeader))]
    private EntrySortColumn _sortColumn = EntrySortColumn.Title;

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(TitleHeader), nameof(UsernameHeader), nameof(UrlHeader), nameof(UpdatedHeader))]
    private bool _sortDescending;

    /// <summary>Вкладка нижней панели просмотра.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsGeneralTabSelected), nameof(IsInfoTabSelected))]
    private EntryDetailsTab _detailsTab = EntryDetailsTab.General;

    /// <summary>Панель просмотра видна; скрывается через «Вид» и кнопку ✕ на панели.</summary>
    [ObservableProperty]
    private bool _isDetailsPanelVisible = true;

    public bool IsGeneralTabSelected => DetailsTab == EntryDetailsTab.General;
    public bool IsInfoTabSelected => DetailsTab == EntryDetailsTab.Info;

    [RelayCommand]
    private void ShowDetailsTab(EntryDetailsTab tab) => DetailsTab = tab;

    [RelayCommand]
    private void ToggleDetailsPanel() => IsDetailsPanelVisible = !IsDetailsPanelVisible;

    public string TitleHeader => ColumnHeader(Strings.ColumnTitle, EntrySortColumn.Title);
    public string UsernameHeader => ColumnHeader(Strings.ColumnUsername, EntrySortColumn.Username);
    public string UrlHeader => ColumnHeader(Strings.ColumnUrl, EntrySortColumn.Url);
    public string UpdatedHeader => ColumnHeader(Strings.ColumnUpdated, EntrySortColumn.Updated);

    /// <summary>Понятное сообщение об ошибке последней операции.</summary>
    [ObservableProperty]
    private string? _errorMessage;

    [ObservableProperty]
    private string? _infoMessage;

    [ObservableProperty]
    private ConfirmDeleteFolderViewModel? _pendingDelete;

    [ObservableProperty]
    private MoveToDialogViewModel? _moveDialog;

    /// <summary>Слот строки статуса синхронизации (внизу экрана): <see cref="StatusBar"/>.</summary>
    [ObservableProperty]
    private object? _statusBarContent;

    /// <summary>Строка статуса синка: <see cref="StatusBarViewModel.Attach"/> при показе экрана.</summary>
    public StatusBarViewModel StatusBar { get; }

    /// <summary>Toast «Пароль скопирован · очистится через N с» (общий для приложения).</summary>
    public ToastViewModel Toast { get; }

    public bool IsAllEntriesSelected => SelectedFolder is null;
    public bool IsSearching => !string.IsNullOrWhiteSpace(SearchQuery);

    public string ListTitle => IsSearching ? Strings.SearchResultsTitle : SelectedFolder?.Name ?? Strings.AllEntries;

    public string MoreTagsLabel => ShowAllTags ? Strings.TagsLess : Strings.TagsMore;

    // ---------------- жизненный цикл ----------------

    public override void OnNavigatedTo()
    {
        Refresh();
        _sync.VaultChanged += OnVaultChangedBySync;
        StatusBar.Attach();   // запускает синк (повторный показ после Настроек — без нового старта)
    }

    /// <summary>Уход с экрана (блокировка, Настройки): забыть детали и списки, чтобы не держать ссылки на данные.</summary>
    public override void OnNavigatedFrom()
    {
        _sync.VaultChanged -= OnVaultChangedBySync;
        StatusBar.Detach();
        _rebuilding = true;
        try
        {
            PendingDelete = null;
            PendingEntryDelete = null;
            Editor = null;
            _dialogs.CloseGenerator();
            _dialogs.CloseSettings();
            MoveDialog = null;
            Details = null;
            SelectedEntry = null;
            SelectedFolder = null;
            Entries.Clear();
            Folders.Clear();
            VisibleTags.Clear();
            _nodes.Clear();
        }
        finally { _rebuilding = false; }
    }

    private void OnVaultChangedBySync(object? sender, EventArgs e) => Refresh();

    /// <summary>
    /// Перестроить дерево, теги, список и детали из текущего <see cref="VaultData"/> (после правки или синка).
    /// Выбранные папка и запись, раскрытие и незавершённое переименование сохраняются, если они ещё есть.
    /// </summary>
    public void Refresh()
    {
        if (_session.Current is not { IsLocked: false }) return;
        var selectedFolderId = SelectedFolder?.Id;
        var selectedEntryId = SelectedEntry?.Id;
        var editing = _nodes.Values.FirstOrDefault(n => n.IsEditing);
        var (editingId, editingName) = (editing?.Id, editing?.EditName);
        _rebuilding = true;
        try
        {
            RebuildTree();
            SelectedFolder = selectedFolderId is not null && _nodes.TryGetValue(selectedFolderId, out var n) ? n : null;
            RebuildTags();
            if (editingId is not null && _nodes.TryGetValue(editingId, out var e))
            {
                e.EditName = editingName ?? e.Name;
                e.IsEditing = true;
            }
        }
        finally { _rebuilding = false; }
        RebuildEntries(selectedEntryId);
    }

    private void RebuildTree()
    {
        var data = Data;
        AllEntriesCount = data.Entries.Count;
        StatusBar.SetEntryCounts(Entries.Count, AllEntriesCount);
        _nodes.Clear();
        Folders.Clear();
        _expanded.IntersectWith(data.Folders.Select(f => f.Id));
        foreach (var node in data.FolderTree) Folders.Add(Build(node, null));

        FolderNodeViewModel Build(FolderNode node, FolderNodeViewModel? parent)
        {
            var vm = new FolderNodeViewModel(this, node, parent, _expanded.Contains(node.Folder.Id));
            _nodes[vm.Id] = vm;
            foreach (var child in node.Children) vm.Children.Add(Build(child, vm));
            return vm;
        }
    }

    private void RebuildTags()
    {
        var all = Data.Tags;
        _selectedTags.IntersectWith(all.Select(t => t.Tag));
        HasTags = all.Count > 0;
        HasMoreTags = all.Count > TopTagCount;
        OnPropertyChanged(nameof(MoreTagsLabel));
        VisibleTags.Clear();
        for (var i = 0; i < all.Count; i++)
        {
            var (tag, count) = all[i];
            var selected = _selectedTags.Contains(tag);
            if (ShowAllTags || i < TopTagCount || selected)   // выбранный тег виден всегда
                VisibleTags.Add(new TagChipViewModel(this, tag, count, selected));
        }
    }

    private void RebuildEntries(string? keepSelectedId)
    {
        var data = Data;
        var resolved = data.Resolve();
        IEnumerable<VaultEntry> source = IsSearching
            ? data.Search(SearchQuery)                             // поиск — по всему хранилищу
            : data.EntriesIn(SelectedFolder?.Id, recursive: true); // папка вместе с подпапками
        if (_selectedTags.Count > 0)
            source = source.Where(e => _selectedTags.All(t => e.Tags.Contains(t, StringComparer.Ordinal)));

        var ordered = SortColumn switch
        {
            EntrySortColumn.Username => OrderBy(source, e => e.Username, StringComparer.CurrentCultureIgnoreCase),
            EntrySortColumn.Url => OrderBy(source, e => e.Url, StringComparer.CurrentCultureIgnoreCase),
            EntrySortColumn.Updated => OrderBy(source, e => e.UpdatedAt, Comparer<long>.Default),
            _ => OrderBy(source, e => e.Title, StringComparer.CurrentCultureIgnoreCase),
        };
        var items = ordered
            .ThenBy(e => e.Id, StringComparer.Ordinal)
            .Select((e, i) => new EntryItemViewModel(this, e, PathText(resolved, data, e.FolderId), IsSearching, i % 2 == 1))
            .ToList();

        _rebuilding = true;
        try
        {
            Entries.Clear();
            foreach (var item in items) Entries.Add(item);
            _multiSelection = [];
            SelectedEntry = keepSelectedId is null ? null : items.FirstOrDefault(i => i.Id == keepSelectedId);
        }
        finally { _rebuilding = false; }
        IsListEmpty = Entries.Count == 0;
        StatusBar.SetEntryCounts(Entries.Count, AllEntriesCount);
        RebuildDetails();
    }

    private IOrderedEnumerable<VaultEntry> OrderBy<TKey>(
        IEnumerable<VaultEntry> source, Func<VaultEntry, TKey> key, IComparer<TKey> comparer) =>
        SortDescending ? source.OrderByDescending(key, comparer) : source.OrderBy(key, comparer);

    private string ColumnHeader(string label, EntrySortColumn column) =>
        column != SortColumn ? label : label + (SortDescending ? " ▼" : " ▲");

    /// <summary>Клик по заголовку: та же колонка — развернуть порядок, другая — начать по возрастанию.</summary>
    [RelayCommand]
    private void SortBy(EntrySortColumn column)
    {
        if (SortColumn == column) { SortDescending = !SortDescending; return; }
        SortColumn = column;
        if (SortDescending) SortDescending = false;
    }

    partial void OnSortColumnChanged(EntrySortColumn value) { RefreshColumnHeaders(); RebuildEntries(SelectedEntry?.Id); }

    partial void OnSortDescendingChanged(bool value) { RefreshColumnHeaders(); RebuildEntries(SelectedEntry?.Id); }

    private void RebuildDetails()
    {
        var entry = SelectedEntry is null || HasMultiSelection ? null : Data.Find(SelectedEntry.Id);
        if (entry is null) { Details = null; return; }
        var revealed = Details?.Id == entry.Id && Details.IsPasswordRevealed;
        Details = new EntryDetailsViewModel(this, entry, Data.PathOf(entry.FolderId), revealed);
    }

    private static string PathText(ResolvedFolders resolved, VaultData data, string folderId) =>
        string.Join(PathSeparator, resolved.PathOf(folderId).Select(id => data.FindFolder(id)?.Name ?? ""));

    partial void OnSelectedFolderChanged(FolderNodeViewModel? value)
    {
        if (_rebuilding) return;
        if (IsSearching) { SearchQuery = ""; return; }   // выбор папки выходит из поиска (OnSearchQueryChanged перестроит)
        RebuildEntries(SelectedEntry?.Id);
    }

    partial void OnSearchQueryChanged(string value)
    {
        if (_rebuilding) return;
        RebuildEntries(SelectedEntry?.Id);
    }

    partial void OnSelectedEntryChanged(EntryItemViewModel? value)
    {
        if (value is null || !_multiSelection.Contains(value)) _multiSelection = value is null ? [] : [value];
        OnPropertyChanged(nameof(SelectedEntries));
        OnPropertyChanged(nameof(HasMultiSelection));
        OnPropertyChanged(nameof(SelectionSummary));
        OnPropertyChanged(nameof(NoSelectionText));
        if (_rebuilding) return;
        RebuildDetails();
    }

    partial void OnShowAllTagsChanged(bool value) => RebuildTags();

    internal void SetExpanded(string folderId, bool expanded)
    {
        if (expanded) _expanded.Add(folderId);
        else _expanded.Remove(folderId);
    }

    /// <summary>Узел дерева по id (после последнего <see cref="Refresh"/>).</summary>
    public FolderNodeViewModel? FindNode(string folderId) => _nodes.GetValueOrDefault(folderId);

    // ---------------- навигация и фильтры ----------------

    [RelayCommand]
    private void SelectAllEntries() => SelectedFolder = null;

    /// <summary>Клик по сегменту пути в деталях: открыть папку в дереве (с раскрытием предков).</summary>
    [RelayCommand]
    private void OpenFolder(string? folderId)
    {
        if (string.IsNullOrEmpty(folderId)) { SelectAllEntries(); return; }
        if (!_nodes.TryGetValue(folderId, out var node)) return;
        for (var p = node.Parent; p is not null; p = p.Parent) p.IsExpanded = true;
        var keep = SelectedEntry?.Id;
        _rebuilding = true;
        try { SearchQuery = ""; SelectedFolder = node; }
        finally { _rebuilding = false; }
        RebuildEntries(keep);
    }

    [RelayCommand]
    private void ToggleTag(TagChipViewModel? chip)
    {
        if (chip is null) return;
        if (!_selectedTags.Remove(chip.Tag)) _selectedTags.Add(chip.Tag);
        chip.IsSelected = _selectedTags.Contains(chip.Tag);
        if (!ShowAllTags) RebuildTags();
        RebuildEntries(SelectedEntry?.Id);
    }

    [RelayCommand]
    private void ClearTags()
    {
        if (_selectedTags.Count == 0) return;
        _selectedTags.Clear();
        RebuildTags();
        RebuildEntries(SelectedEntry?.Id);
    }

    [RelayCommand]
    private void ToggleMoreTags() => ShowAllTags = !ShowAllTags;

    [RelayCommand]
    private void ClearSearch() => SearchQuery = "";

    [RelayCommand]
    private void DismissMessage()
    {
        ErrorMessage = null;
        InfoMessage = null;
    }

    /// <summary>🔒: как Ctrl/Cmd+L и автоблокировка — буфер очищается, синк останавливается, экран стирается.</summary>
    [RelayCommand]
    private void Lock() => _locker.Lock();

    /// <summary>«Выход» в меню «Хранилище»: закрыть приложение (Exit очистит буфер).</summary>
    [RelayCommand]
    private void Exit()
    {
        if (Avalonia.Application.Current?.ApplicationLifetime
            is Avalonia.Controls.ApplicationLifetimes.IClassicDesktopStyleApplicationLifetime desktop)
            desktop.Shutdown();
    }

    /// <summary>⚙ Настройки: отдельное немодальное окно, хранилище за ним остаётся доступным.</summary>
    [RelayCommand]
    private void OpenSettings()
    {
        if (_session.Current is not { IsLocked: false }) return;
        _dialogs.ShowSettings();
    }

    // ---------------- копирование ----------------

    // Безопасный буфер (маркер «секрет», очистка по таймауту из Настроек) + toast с обратным отсчётом;
    // ошибка буфера — toast без отсчёта. При множественном выборе — первая (фокусная) запись:
    // Details при мультивыборе не создаётся, но копировать логин/пароль всё равно можно.

    private VaultEntry? SelectedVaultEntry =>
        _session.Current is { IsLocked: false } && SelectedEntry is { } item ? Data.Find(item.Id) : null;

    private bool CanCopyPassword() => SelectedVaultEntry is { Password.Length: > 0 };
    private bool CanCopyUsername() => SelectedVaultEntry is { Username.Length: > 0 };
    private bool CanCopyUrl() => SelectedVaultEntry is { Url.Length: > 0 };
    private bool CanOpenUrl() => SelectedVaultEntry is { Url.Length: > 0 };
    private bool CanActOnEntry() => SelectedEntry is not null && _session.Current is { IsLocked: false };

    [RelayCommand(CanExecute = nameof(CanCopyPassword))]
    private Task CopyPasswordAsync() => CopyAsync(SelectedVaultEntry?.Password, CopiedItem.Password);

    [RelayCommand(CanExecute = nameof(CanCopyUsername))]
    private Task CopyUsernameAsync() => CopyAsync(SelectedVaultEntry?.Username, CopiedItem.Login);

    [RelayCommand(CanExecute = nameof(CanCopyUrl))]
    private Task CopyUrlAsync() => CopyAsync(SelectedVaultEntry?.Url, CopiedItem.Value);

    /// <summary>↗ / Ctrl+U: открыть URL выбранной записи в браузере (только http/https).</summary>
    [RelayCommand(CanExecute = nameof(CanOpenUrl))]
    private async Task OpenUrlAsync()
    {
        var url = SelectedVaultEntry?.Url;
        if (string.IsNullOrWhiteSpace(url)) return;
        if (!await _urls.OpenAsync(url)) ErrorMessage = Strings.ErrorOpenUrlFailed;
    }

    private async Task CopyAsync(string? text, CopiedItem item)
    {
        if (string.IsNullOrEmpty(text)) return;
        await _copy.CopyAsync(text, item);
    }

    // ---------------- папки ----------------

    /// <summary>«+» у заголовка «Папки» (<c>null</c>) или «Новая подпапка» в меню папки. Сразу — переименование.</summary>
    [RelayCommand]
    private async Task NewFolderAsync(FolderNodeViewModel? parent)
    {
        var parentId = parent?.Id;
        var name = UniqueFolderName(parentId);
        VaultFolder? created = null;
        if (!await ApplyAsync(() => created = Data.AddFolder(name, parentId))) return;
        if (parent is not null && _nodes.TryGetValue(parent.Id, out var p)) p.IsExpanded = true;
        if (created is not null && _nodes.TryGetValue(created.Id, out var node))
        {
            SelectedFolder = node;
            BeginRename(node);
        }
    }

    private string UniqueFolderName(string? parentId)
    {
        var siblings = (parentId is null ? Folders : FindNode(parentId)?.Children ?? [])
            .Select(n => n.Name).ToHashSet(StringComparer.CurrentCultureIgnoreCase);
        var name = Strings.NewFolderName;
        for (var i = 2; siblings.Contains(name); i++)
            name = string.Format(CultureInfo.CurrentCulture, "{0} {1}", Strings.NewFolderName, i);
        return name;
    }

    /// <summary>Двойной клик / F2: имя редактируется прямо в дереве.</summary>
    [RelayCommand]
    private void BeginRename(FolderNodeViewModel? node)
    {
        node ??= SelectedFolder;
        if (node is null) return;
        foreach (var other in _nodes.Values.Where(n => n.IsEditing && n != node)) other.IsEditing = false;
        node.EditName = node.Name;
        node.IsEditing = true;
    }

    [RelayCommand]
    private void CancelRename(FolderNodeViewModel? node)
    {
        if (node is null) return;
        node.IsEditing = false;
        node.EditName = node.Name;
    }

    /// <summary>Enter / потеря фокуса. Ошибка имени — сообщение, поле остаётся открытым.</summary>
    [RelayCommand]
    private async Task CommitRenameAsync(FolderNodeViewModel? node)
    {
        if (node is not { IsEditing: true }) return;
        var name = node.EditName;
        if (string.Equals(name.Trim(), node.Name, StringComparison.Ordinal))
        {
            node.IsEditing = false;
            ErrorMessage = null;
            return;
        }
        node.IsEditing = false;
        if (!await ApplyAsync(() => Data.RenameFolder(node.Id, name)) && _nodes.TryGetValue(node.Id, out var current)
            && current == node)
        {
            node.EditName = name;
            node.IsEditing = true;
        }
    }

    /// <summary>«Удалить» — сначала подтверждение с числом записей и подпапок.</summary>
    [RelayCommand]
    private void RequestDeleteFolder(FolderNodeViewModel? node)
    {
        node ??= SelectedFolder;
        if (node is null) return;
        PendingDelete = new ConfirmDeleteFolderViewModel(node.Id, node.Name, DeleteConfirmationText(node));
    }

    /// <summary>
    /// «Удалить папку «X»? 12 записей и 2 подпапки переместятся в «Работа».» Числа — содержимое самой папки
    /// (записи в ней и её прямые подпапки): именно они переходят к родителю, вложенное едет вместе с подпапками.
    /// </summary>
    public static string DeleteConfirmationText(FolderNodeViewModel node)
    {
        var c = CultureInfo.CurrentCulture;
        var question = string.Format(c, Strings.DeleteFolderQuestion, node.Name);
        int entries = node.EntryCount, folders = node.Children.Count;
        if (entries == 0 && folders == 0) return question + " " + Strings.DeleteFolderEmpty;

        string what;
        bool single;
        if (entries > 0 && folders > 0)
        {
            what = string.Format(c, Strings.AndJoin,
                RussianPlural.Format(entries, Strings.PluralEntries), RussianPlural.Format(folders, Strings.PluralSubfolders));
            single = false;
        }
        else
        {
            var n = entries > 0 ? entries : folders;
            what = RussianPlural.Format(n, entries > 0 ? Strings.PluralEntries : Strings.PluralSubfolders);
            single = RussianPlural.Of(n) == RussianPlural.Form.One;
        }

        var moves = node.Parent is null
            ? string.Format(c, single ? Strings.DeleteFolderMovesOneRoot : Strings.DeleteFolderMovesManyRoot, what)
            : string.Format(c, single ? Strings.DeleteFolderMovesOne : Strings.DeleteFolderMovesMany, what, node.Parent.Name);
        return question + " " + moves;
    }

    [RelayCommand]
    private async Task ConfirmDeleteAsync()
    {
        var pending = PendingDelete;
        if (pending is null) return;
        PendingDelete = null;
        var parentId = FindNode(pending.FolderId)?.Parent?.Id;
        var wasSelected = SelectedFolder?.Id == pending.FolderId;
        if (!await ApplyAsync(() => Data.DeleteFolder(pending.FolderId))) return;
        if (wasSelected) SelectedFolder = parentId is null ? null : FindNode(parentId);
    }

    [RelayCommand]
    private void CancelDelete() => PendingDelete = null;

    // ---------------- перенос ----------------

    /// <summary>«Переместить в…» для папки.</summary>
    [RelayCommand]
    private void RequestMoveFolder(FolderNodeViewModel? node)
    {
        node ??= SelectedFolder;
        if (node is null) return;
        var item = new DragPayload(DragKind.Folder, node.Id);
        MoveDialog = new MoveToDialogViewModel(item,
            string.Format(CultureInfo.CurrentCulture, Strings.MoveFolderTitle, node.Name), MoveTargets(item));
    }

    /// <summary>«Переместить в…» для записи (по умолчанию — выбранной).</summary>
    [RelayCommand(CanExecute = nameof(CanActOnEntry))]
    private void RequestMoveEntry(EntryItemViewModel? entry)
    {
        entry ??= SelectedEntry;
        if (entry is null) return;
        var item = new DragPayload(DragKind.Entry, entry.Id);
        // Строка внутри множественного выбора — переносим весь выбор (UI.md §2).
        if (SelectedEntries.Count > 1 && SelectedEntries.Contains(entry))
        {
            var ids = SelectedEntries.Select(e => e.Id).ToList();
            MoveDialog = new MoveToDialogViewModel(item,
                string.Format(CultureInfo.CurrentCulture, Strings.MoveEntriesTitle,
                    RussianPlural.Format(ids.Count, Strings.PluralEntries)),
                MoveTargets(item, ids), ids);
            return;
        }
        MoveDialog = new MoveToDialogViewModel(item,
            string.Format(CultureInfo.CurrentCulture, Strings.MoveEntryTitle, entry.Title), MoveTargets(item));
    }

    private List<MoveTargetViewModel> MoveTargets(DragPayload item, IReadOnlyList<string>? entryIds = null)
    {
        bool Can(string? target) => entryIds is null ? CanDrop(item, target) : CanMoveEntries(entryIds, target);
        var targets = new List<MoveTargetViewModel> { new("", Strings.RootFolderName, 0, Can(null)) };
        foreach (var root in Folders)
            foreach (var n in root.SelfAndDescendants())
                targets.Add(new MoveTargetViewModel(n.Id, n.Name, n.Depth, Can(n.Id)));
        return targets;
    }

    /// <summary>Хотя бы одну из записей имеет смысл переносить в <paramref name="targetFolderId"/>.</summary>
    private bool CanMoveEntries(IReadOnlyList<string> ids, string? targetFolderId) =>
        ids.Any(id => CanDrop(new DragPayload(DragKind.Entry, id), targetFolderId));

    /// <summary>Перенос нескольких записей разом; уже лежащие в целевой папке пропускаются. Одно сохранение.</summary>
    public async Task<bool> MoveEntriesAsync(IReadOnlyList<string> ids, string? targetFolderId)
    {
        var target = targetFolderId ?? "";
        if (_session.Current is not { IsLocked: false }) return false;
        var resolved = Data.Resolve();
        var movable = ids.Where(id => Data.Find(id) is { } e && resolved.FolderOf(e.FolderId) != target).ToList();
        if (movable.Count == 0) return false;
        return await ApplyAsync(() => { foreach (var id in movable) Data.MoveEntry(id, target); });
    }

    [RelayCommand]
    private async Task ConfirmMoveAsync()
    {
        var dialog = MoveDialog;
        if (dialog is not { CanConfirm: true }) return;
        MoveDialog = null;
        if (dialog.EntryIds is { Count: > 1 } ids) await MoveEntriesAsync(ids, dialog.Selected!.FolderId);
        else await DropAsync(dialog.Item, dialog.Selected!.FolderId);
    }

    [RelayCommand]
    private void CancelMove() => MoveDialog = null;

    /// <summary>
    /// Можно ли бросить <paramref name="item"/> на папку (<c>null</c>/"" — корень, «Все записи»): не в себя и не в
    /// потомка, не глубже 8 уровней, не туда, где уже лежит. Для подсветки цели при drag & drop и диалога.
    /// </summary>
    public bool CanDrop(DragPayload item, string? targetFolderId)
    {
        var target = targetFolderId ?? "";
        if (_session.Current is not { IsLocked: false }) return false;
        var resolved = Data.Resolve();
        if (target != "" && !resolved.IsLive(target)) return false;
        if (item.Kind == DragKind.Entry)
        {
            var entry = Data.Find(item.Id);
            return entry is not null && resolved.FolderOf(entry.FolderId) != target;
        }

        if (!_nodes.TryGetValue(item.Id, out var node)) return false;
        if ((node.Parent?.Id ?? "") == target) return false;
        if (target != "" && resolved.IsSelfOrDescendant(target, node.Id)) return false;
        var targetDepth = target == "" ? 0 : resolved.Depths[target];
        return targetDepth + node.Height <= FolderResolver.MaxDepth;
    }

    /// <summary>
    /// Бросить на папку (drag & drop или «Переместить в…»). То же место — ничего не делает; нарушение
    /// ограничений — понятное сообщение в <see cref="ErrorMessage"/>.
    /// </summary>
    public async Task<bool> DropAsync(DragPayload item, string? targetFolderId)
    {
        var target = targetFolderId ?? "";
        if (_session.Current is not { IsLocked: false }) return false;
        if (item.Kind == DragKind.Entry)
        {
            var entry = Data.Find(item.Id);
            if (entry is not null && Data.Resolve().FolderOf(entry.FolderId) == target) return false;
            return await ApplyAsync(() => Data.MoveEntry(item.Id, target));
        }

        var folder = Data.FindFolder(item.Id);
        if (folder is not null && target != "")
        {
            var resolved = Data.Resolve();
            if (resolved.IsSelfOrDescendant(target, folder.Id))
            {
                ErrorMessage = Strings.ErrorMoveIntoDescendant;   // до ядра: InvalidOperationException у него общий
                return false;
            }
        }
        if (folder is not null && (FindNode(folder.Id)?.Parent?.Id ?? "") == target) return false;
        if (!await ApplyAsync(() => Data.MoveFolder(item.Id, target))) return false;
        if (target != "" && _nodes.TryGetValue(target, out var t)) t.IsExpanded = true;
        return true;
    }

    // ---------------- применение правки ----------------

    /// <summary>
    /// Выполнить правку <see cref="VaultData"/>, перестроить экран и сохранить. Ошибки ядра — понятным сообщением:
    /// неверное имя (<see cref="ArgumentException"/>), глубина (<see cref="InvalidOperationException"/>; перенос в
    /// потомка отсекается раньше), папку/запись удалили (<see cref="KeyNotFoundException"/>, например синком).
    /// </summary>
    private async Task<bool> ApplyAsync(Action change)
    {
        ErrorMessage = null;
        try
        {
            change();
        }
        catch (KeyNotFoundException)
        {
            ErrorMessage = Strings.ErrorFolderNotFound;
            Refresh();
            return false;
        }
        catch (ArgumentException)
        {
            ErrorMessage = string.Format(CultureInfo.CurrentCulture, Strings.ErrorFolderName, VaultFolder.MaxNameLength);
            return false;
        }
        catch (InvalidOperationException)
        {
            ErrorMessage = string.Format(CultureInfo.CurrentCulture, Strings.ErrorFolderTooDeep, FolderResolver.MaxDepth);
            return false;
        }

        Refresh();
        try
        {
            await _session.SaveAsync();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            ErrorMessage = Strings.ErrorSaveFailed;   // правка в памяти остаётся; сохранится со следующей
        }
        return true;
    }
}
