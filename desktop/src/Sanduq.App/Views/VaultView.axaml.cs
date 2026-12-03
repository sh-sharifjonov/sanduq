using System.ComponentModel;
using System.Windows.Input;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Controls.Primitives;
using Avalonia.Interactivity;
using Avalonia.VisualTree;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using ICommand = System.Windows.Input.ICommand;

namespace Sanduq.App.Views;

/// <summary>
/// Главный экран. Код здесь — только связь жестов с командами <see cref="VaultViewModel"/>: drag & drop
/// (решение «можно ли бросить» и сам перенос — в ViewModel), Ctrl/Cmd+F, двойной клик и потеря фокуса при
/// переименовании.
/// </summary>
public partial class VaultView : UserControl
{
    /// <summary>Формат перетаскивания внутри приложения: «folder:&lt;id&gt;» / «entry:&lt;id&gt;».</summary>
    internal static readonly DataFormat<string> DragFormat = DataFormat.CreateStringApplicationFormat("sanduq-item");

    private const double DragThreshold = 6;

    private Point? _pressPoint;
    private DragPayload? _pressPayload;
    private bool _dragging;

    public VaultView()
    {
        InitializeComponent();

        foreach (var source in new Control[] { FolderTree, EntryList })
        {
            source.AddHandler(PointerPressedEvent, OnItemPointerPressed, RoutingStrategies.Tunnel, handledEventsToo: true);
            source.AddHandler(PointerMovedEvent, OnItemPointerMoved, RoutingStrategies.Tunnel, handledEventsToo: true);
            source.AddHandler(PointerReleasedEvent, (_, _) => ResetPress(), RoutingStrategies.Tunnel, handledEventsToo: true);
        }

        AddHandler(KeyDownEvent, OnPreviewKeyDown, RoutingStrategies.Tunnel);
        FolderPane.AddHandler(DragDrop.DragOverEvent, OnDragOver);
        FolderPane.AddHandler(DragDrop.DropEvent, OnDrop);
        FolderTree.AddHandler(DoubleTappedEvent, OnTreeDoubleTapped, RoutingStrategies.Bubble, handledEventsToo: true);
        FolderTree.AddHandler(LostFocusEvent, OnTreeLostFocus, RoutingStrategies.Bubble, handledEventsToo: true);

        EntryList.SelectionChanged += OnEntrySelectionChanged;
        EntryList.AddHandler(DoubleTappedEvent, OnEntryDoubleTapped, RoutingStrategies.Bubble, handledEventsToo: true);
        AddHandler(InputElement.TextInputEvent, OnWindowTextInput, RoutingStrategies.Tunnel, handledEventsToo: true);
        foreach (var grip in FindGrips()) WireGrip(grip);
        DetailsSplitter.AddHandler(PointerReleasedEvent, (_, _) => RememberDetailsHeight(), RoutingStrategies.Bubble, handledEventsToo: true);
    }

    private IEnumerable<Thumb> FindGrips() => new[] { TitleGrip, UsernameGrip, PasswordGrip, UrlGrip, UpdatedGrip };

    private void WireGrip(Thumb grip)
    {
        grip.DragDelta += OnGripDragDelta;
        grip.DragCompleted += OnGripDragCompleted;
    }

    // ---------------- таблица: колонки, выбор, двойной клик ----------------

    private EntryColumnViewModel? ColumnOf(object? sender) =>
        sender is Thumb { Tag: string key } ? ViewModel?.Columns.FirstOrDefault(c => c.Key == key) : null;

    private void OnGripDragDelta(object? sender, VectorEventArgs e)
    {
        if (ColumnOf(sender) is { } column) column.Width += e.Vector.X;
    }

    private async void OnGripDragCompleted(object? sender, VectorEventArgs e)   // обработчик события UI
    {
        if (ViewModel is { } vm) await vm.SaveColumnsAsync();
    }

    private void OnEntrySelectionChanged(object? sender, SelectionChangedEventArgs e) =>
        ViewModel?.UpdateSelection(EntryList.SelectedItems?.OfType<EntryItemViewModel>().ToList() ?? []);

    /// <summary>Двойной клик по строке — диалог записи (как «Изменить»).</summary>
    private void OnEntryDoubleTapped(object? sender, TappedEventArgs e)
    {
        if (ContextOf<EntryItemViewModel>(e.Source) is { } entry && ViewModel is { } vm)
        {
            vm.SelectedEntry = entry;
            vm.EditEntryCommand.Execute(null);
        }
    }

    // ---------------- панель просмотра: высота и скрытие ----------------

    private GridLength _detailsHeight = new(280);
    private VaultViewModel? _subscribed;

    private void RememberDetailsHeight()
    {
        var row = RightGrid.RowDefinitions[2];
        if (row.Height.Value > 0) _detailsHeight = row.Height;
    }

    private void ApplyDetailsVisibility()
    {
        var row = RightGrid.RowDefinitions[2];
        if (ViewModel is { IsDetailsPanelVisible: false })
        {
            RememberDetailsHeight();
            row.Height = new GridLength(0);
        }
        else row.Height = _detailsHeight;
    }

    protected override void OnDataContextChanged(EventArgs e)
    {
        base.OnDataContextChanged(e);
        if (_subscribed is not null) _subscribed.PropertyChanged -= OnViewModelPropertyChanged;
        _subscribed = ViewModel;
        if (_subscribed is not null) _subscribed.PropertyChanged += OnViewModelPropertyChanged;
        ApplyDetailsVisibility();
    }

    private void OnViewModelPropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(VaultViewModel.IsDetailsPanelVisible)) ApplyDetailsVisibility();
    }

    private VaultViewModel? ViewModel => DataContext as VaultViewModel;

    /// <summary>macOS: меню в системной строке (<c>NativeMenu</c>); в окне оно скрыто (<see cref="VaultViewModel.ShowInWindowMenu"/>).</summary>
    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        if (ViewModel is { ShowInWindowMenu: false } vm && TopLevel.GetTopLevel(this) is { } top)
        {
            var command = top.PlatformSettings?.HotkeyConfiguration.CommandModifiers ?? KeyModifiers.Control;
            NativeMenu.SetMenu(top, BuildNativeMenu(vm, command));
        }
    }

    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        if (TopLevel.GetTopLevel(this) is { } top) NativeMenu.SetMenu(top, null);
        base.OnDetachedFromVisualTree(e);
    }

    internal static NativeMenu BuildNativeMenu(VaultViewModel vm, KeyModifiers commandModifiers = KeyModifiers.Control)
    {
        var menu = new NativeMenu();
        menu.Items.Add(Group(Strings.MenuVault,
            Item(SyncStrings.SyncNowTip, vm.StatusBar.SyncCommand),
            Separator(),
            Item(Strings.MenuChangePassword, vm.OpenSettingsCommand),
            Item(Strings.MenuExport, vm.OpenSettingsCommand),
            Separator(),
            Item(Strings.LockButton, vm.LockCommand),
            Separator(),
            Item(Strings.MenuExit, vm.ExitCommand)));
        menu.Items.Add(Group(Strings.MenuEdit,
            Item(Strings.MenuCopyLogin, vm.CopyUsernameCommand),
            Item(Strings.MenuCopyPassword, vm.CopyPasswordCommand),
            Item(Strings.MenuOpenUrl, vm.OpenUrlCommand)));
        menu.Items.Add(Group(Strings.MenuEntry,
            Item(Strings.MenuNewEntry, vm.NewEntryCommand),
            Item(Strings.MenuEditEntry, vm.EditEntryCommand),
            Separator(),
            Item(Strings.MenuDeleteEntry, vm.RequestDeleteEntryCommand)));
        // Переименование/перенос/удаление папки требуют параметра (выбранный узел): в NativeMenu пункт
        // создаётся один раз и параметр не обновляется, поэтому эти действия остаются в контексте дерева.
        menu.Items.Add(Group(Strings.MenuFolders, Item(Strings.MenuNewFolder, vm.NewFolderCommand)));
        menu.Items.Add(Group(Strings.MenuView,
            Group(Strings.MenuTheme,
                ThemeItem(Strings.ThemeLight, vm, AppTheme.Light),
                ThemeItem(Strings.ThemeDark, vm, AppTheme.Dark),
                ThemeItem(Strings.ThemeSystem, vm, AppTheme.System)),
            Group(Strings.MenuColumns,
                ColumnItem(Strings.ColumnUsername, vm.UsernameColumn),
                ColumnItem(Strings.ColumnPassword, vm.PasswordColumn),
                ColumnItem(Strings.ColumnUrl, vm.UrlColumn),
                ColumnItem(Strings.ColumnUpdated, vm.UpdatedColumn)),
            DetailsPanelItem(vm)));
        menu.Items.Add(Group(Strings.MenuService,
            new NativeMenuItem(Strings.MenuGenerator) { Command = vm.OpenGeneratorCommand, Gesture = new KeyGesture(Key.G, commandModifiers) },
            Item(Strings.MenuSettings, vm.OpenSettingsCommand)));
        menu.Items.Add(Group(Strings.MenuHelp, Item(Strings.MenuAbout, vm.ShowAboutCommand)));
        return menu;
    }

    private static NativeMenuItem ThemeItem(string header, VaultViewModel vm, AppTheme theme)
    {
        var item = new NativeMenuItem(header)
        {
            ToggleType = NativeMenuItemToggleType.Radio,
            Command = vm.SetThemeCommand,
            CommandParameter = theme,
        };
        void Sync() => item.IsChecked = theme switch
        {
            AppTheme.Light => vm.IsThemeLight,
            AppTheme.Dark => vm.IsThemeDark,
            _ => vm.IsThemeSystem,
        };
        Sync();
        vm.PropertyChanged += (_, _) => Sync();
        return item;
    }

    private static NativeMenuItem ColumnItem(string header, EntryColumnViewModel column)
    {
        var item = new NativeMenuItem(header) { ToggleType = NativeMenuItemToggleType.CheckBox, IsChecked = column.IsVisible };
        item.Click += (_, _) => column.IsVisible = !column.IsVisible;
        column.PropertyChanged += (_, e) => { if (e.PropertyName == nameof(column.IsVisible)) item.IsChecked = column.IsVisible; };
        return item;
    }

    private static NativeMenuItem DetailsPanelItem(VaultViewModel vm)
    {
        var item = new NativeMenuItem(Strings.MenuDetailsPanel) { ToggleType = NativeMenuItemToggleType.CheckBox, IsChecked = vm.IsDetailsPanelVisible };
        item.Click += (_, _) => vm.ToggleDetailsPanelCommand.Execute(null);
        vm.PropertyChanged += (_, e) => { if (e.PropertyName == nameof(vm.IsDetailsPanelVisible)) item.IsChecked = vm.IsDetailsPanelVisible; };
        return item;
    }

    private static NativeMenuItem Group(string header, params NativeMenuItemBase[] items)
    {
        var item = new NativeMenuItem(header);
        var submenu = new NativeMenu();
        foreach (var child in items) submenu.Items.Add(child);
        item.Menu = submenu;
        return item;
    }

    private static NativeMenuItem Item(string header, ICommand command) => new(header) { Command = command };

    private static NativeMenuItemSeparator Separator() => new();

    /// <summary>
    /// Ctrl/Cmd+F — поиск; Del/Enter/F2 — действия таблицы и дерева; печатный символ при фокусе в
    /// таблице — type-to-search (UI.md §2). Туннель — раньше дочерних элементов.
    /// </summary>
    private void OnPreviewKeyDown(object? sender, KeyEventArgs e)
    {
        var command = TopLevel.GetTopLevel(this)?.PlatformSettings?.HotkeyConfiguration.CommandModifiers
                      ?? KeyModifiers.Control;   // Ctrl, на macOS — Cmd
        if (e.Key == Key.F && e.KeyModifiers == command)
        {
            SearchBox.Focus();
            SearchBox.SelectAll();
            e.Handled = true;
            return;
        }

        if (ViewModel is not { } vm || e.Handled) return;
        // Del/Enter/F2 и type-to-search — только когда фокус не в поле ввода (там Del стирает текст).
        if (TopLevel.GetTopLevel(this)?.FocusManager?.GetFocusedElement() is TextBox) return;
        var focused = TopLevel.GetTopLevel(this)?.FocusManager?.GetFocusedElement();
        var inList = focused is Control c && IsDescendantOf(c, EntryList);
        if (!inList && focused is not ListBox) return;

        if (e.KeyModifiers == KeyModifiers.None && e.Key == Key.Delete)
        {
            Run(vm.RequestDeleteEntryCommand, e);
        }
        else if (e.KeyModifiers == KeyModifiers.None && e.Key is Key.Enter or Key.Return)
        {
            Run(vm.EditEntryCommand, e);
        }
        else if (e.KeyModifiers == KeyModifiers.None && e.Key == Key.F2)
        {
            Run(vm.BeginRenameCommand, e);
        }
    }

    /// <summary>Печатный символ при фокусе в таблице — уводим в поиск (UI.md: «ввод текста в таблице»).</summary>
    private void OnWindowTextInput(object? sender, TextInputEventArgs e)
    {
        if (e.Handled || ViewModel is null || string.IsNullOrEmpty(e.Text)) return;
        var focused = TopLevel.GetTopLevel(this)?.FocusManager?.GetFocusedElement();
        if (focused is TextBox) return;
        if (focused is not Control c || !IsDescendantOf(c, EntryList)) return;

        SearchBox.Focus();
        SearchBox.Text = (SearchBox.Text ?? "") + e.Text;
        SearchBox.CaretIndex = SearchBox.Text.Length;
        e.Handled = true;
    }

    private static bool IsDescendantOf(Control child, Control ancestor)
    {
        for (var v = child; v is not null; v = v.Parent as Control)
            if (ReferenceEquals(v, ancestor)) return true;
        return false;
    }

    private static void Run(ICommand command, KeyEventArgs e)
    {
        e.Handled = true;
        if (command.CanExecute(null)) command.Execute(null);
    }

    private static T? ContextOf<T>(object? source) where T : class
    {
        for (var v = source as Visual; v is not null; v = v.GetVisualParent())
        {
            if (v is StyledElement { DataContext: T match }) return match;
            if (v is TreeView or ListBox) break;
        }
        return null;
    }

    // ---------------- переименование ----------------

    private void OnTreeDoubleTapped(object? sender, TappedEventArgs e)
    {
        if (ContextOf<FolderNodeViewModel>(e.Source) is { IsEditing: false } node)
            node.Owner.BeginRenameCommand.Execute(node);
    }

    private void OnTreeLostFocus(object? sender, RoutedEventArgs e)
    {
        if (e.Source is TextBox { DataContext: FolderNodeViewModel { IsEditing: true } node })
            node.Owner.CommitRenameCommand.Execute(node);
    }

    // ---------------- drag & drop ----------------

    private void OnItemPointerPressed(object? sender, PointerPressedEventArgs e)
    {
        ResetPress();
        if (!e.GetCurrentPoint(this).Properties.IsLeftButtonPressed || e.Source is TextBox) return;
        _pressPayload = ContextOf<FolderNodeViewModel>(e.Source) is { IsEditing: false } folder
            ? new DragPayload(DragKind.Folder, folder.Id)
            : ContextOf<EntryItemViewModel>(e.Source) is { } entry ? new DragPayload(DragKind.Entry, entry.Id) : null;
        if (_pressPayload is not null) _pressPoint = e.GetPosition(this);
    }

    private async void OnItemPointerMoved(object? sender, PointerEventArgs e)   // обработчик события UI
    {
        if (_dragging || _pressPoint is not { } start || _pressPayload is not { } payload) return;
        if (!e.GetCurrentPoint(this).Properties.IsLeftButtonPressed) { ResetPress(); return; }
        var delta = e.GetPosition(this) - start;
        if (Math.Abs(delta.X) < DragThreshold && Math.Abs(delta.Y) < DragThreshold) return;

        _dragging = true;
        try
        {
            var transfer = new DataTransfer();
            transfer.Add(DataTransferItem.Create(DragFormat, payload.Encode()));
            await DragDrop.DoDragDropAsync(e, transfer, DragDropEffects.Move);
        }
        finally
        {
            _dragging = false;
            ResetPress();
        }
    }

    private void ResetPress()
    {
        _pressPoint = null;
        _pressPayload = null;
    }

    /// <summary>Цель броска: папка под курсором или «Все записи» (корень). <c>false</c> — не цель.</summary>
    private bool TryGetDropTarget(object? source, out string? folderId)
    {
        folderId = null;
        if (ContextOf<FolderNodeViewModel>(source) is { } node) { folderId = node.Id; return true; }
        for (var v = source as Visual; v is not null; v = v.GetVisualParent())
            if (ReferenceEquals(v, AllEntriesButton)) return true;
        return false;
    }

    private static DragPayload? PayloadOf(DragEventArgs e) => DragPayload.TryDecode(e.DataTransfer.TryGetValue(DragFormat));

    private void OnDragOver(object? sender, DragEventArgs e)
    {
        var ok = ViewModel is { } vm && PayloadOf(e) is { } payload
                 && TryGetDropTarget(e.Source, out var target) && vm.CanDrop(payload, target);
        e.DragEffects = ok ? DragDropEffects.Move : DragDropEffects.None;
        e.Handled = true;
    }

    private async void OnDrop(object? sender, DragEventArgs e)   // обработчик события UI
    {
        e.Handled = true;
        if (ViewModel is not { } vm || PayloadOf(e) is not { } payload || !TryGetDropTarget(e.Source, out var target)) return;
        await vm.DropAsync(payload, target);
    }
}
