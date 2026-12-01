using System.Windows.Input;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.VisualTree;
using Sanduq.App.Resources;
using Sanduq.App.ViewModels;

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
    }

    private VaultViewModel? ViewModel => DataContext as VaultViewModel;

    /// <summary>macOS: меню в системной строке (<c>NativeMenu</c>); в окне оно скрыто (<see cref="VaultViewModel.ShowInWindowMenu"/>).</summary>
    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        if (ViewModel is { ShowInWindowMenu: false } vm && TopLevel.GetTopLevel(this) is { } top)
            NativeMenu.SetMenu(top, BuildNativeMenu(vm));
    }

    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        if (TopLevel.GetTopLevel(this) is { } top) NativeMenu.SetMenu(top, null);
        base.OnDetachedFromVisualTree(e);
    }

    private static NativeMenu BuildNativeMenu(VaultViewModel vm)
    {
        var menu = new NativeMenu();
        menu.Items.Add(Group(Strings.MenuVault,
            Item(SyncStrings.SyncNowTip, vm.StatusBar.SyncCommand),
            Separator(),
            Item(Strings.MenuChangePassword, vm.OpenSettingsCommand),
            Item(Strings.MenuExport, vm.OpenSettingsCommand),
            Separator(),
            Item(Strings.LockButton, vm.LockCommand)));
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
        menu.Items.Add(Group(Strings.MenuService, Item(Strings.MenuSettings, vm.OpenSettingsCommand)));
        return menu;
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

    /// <summary>Ctrl/Cmd+F — до дочерних элементов (туннель), чтобы список или дерево не перехватили.</summary>
    private void OnPreviewKeyDown(object? sender, KeyEventArgs e)
    {
        var command = TopLevel.GetTopLevel(this)?.PlatformSettings?.HotkeyConfiguration.CommandModifiers
                      ?? KeyModifiers.Control;   // Ctrl, на macOS — Cmd
        if (e.Key == Key.F && e.KeyModifiers == command)
        {
            SearchBox.Focus();
            SearchBox.SelectAll();
            e.Handled = true;
        }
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
