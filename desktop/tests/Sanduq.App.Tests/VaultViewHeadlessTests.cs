using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

namespace Sanduq.App.Tests;

public sealed class VaultViewHeadlessTests
{
    private static (Window Window, VaultView View) Show(MainScreen s)
    {
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        Dispatcher.UIThread.RunJobs();
        var view = Assert.Single(window.GetVisualDescendants().OfType<VaultView>());
        return (window, view);
    }

    private static T Named<T>(Visual root, string name) where T : Control =>
        root.GetVisualDescendants().OfType<T>().Single(c => c.Name == name);

    [AvaloniaFact]
    public void MainScreen_ShowsTree_List_AndStatusSlot()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        var tree = Named<TreeView>(view, "FolderTree");
        Assert.Equal(2, tree.GetVisualDescendants().OfType<TreeViewItem>().Count());   // корневые папки свёрнуты
        var list = Named<ListBox>(view, "EntryList");
        Assert.Equal(6, list.GetVisualDescendants().OfType<ListBoxItem>().Count());
        Assert.Contains(view.GetVisualDescendants().OfType<ContentControl>(), c => c.Name == "StatusBarSlot");

        s.Node(s.Work).IsExpanded = true;
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(3, tree.GetVisualDescendants().OfType<TreeViewItem>().Count());
        window.Close();
    }

    [AvaloniaFact]
    public void SelectingEntry_ShowsMaskedPassword_InDetails()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();

        var password = Named<TextBlock>(view, "PasswordText");
        Assert.Equal(EntryDetailsViewModel.PasswordMask, password.Text);
        Named<Avalonia.Controls.Primitives.ToggleButton>(view, "RevealButton").IsChecked = true;
        Dispatcher.UIThread.RunJobs();
        Assert.True(password.Text == MainScreen.SecretPassword);
        window.Close();
    }

    [AvaloniaFact]
    public void DeleteRequest_ShowsConfirmationOverlay()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Assert.False(Named<Border>(view, "DeleteDialog").IsVisible);

        s.Vm.RequestDeleteFolderCommand.Execute(s.Node(s.Dev));
        Dispatcher.UIThread.RunJobs();

        Assert.True(Named<Border>(view, "DeleteDialog").IsVisible);
        Assert.Equal(s.Vm.PendingDelete!.Message, Named<TextBlock>(view, "DeleteMessage").Text);
        window.Close();
    }

    [AvaloniaFact]
    public void MoveDialog_ShowsTargets()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        s.Vm.RequestMoveFolderCommand.Execute(s.Node(s.Dev));
        Dispatcher.UIThread.RunJobs();

        Assert.True(Named<Border>(view, "MoveDialogOverlay").IsVisible);
        var items = Named<ListBox>(view, "MoveTargets").GetVisualDescendants().OfType<ListBoxItem>().ToList();
        Assert.Equal(5, items.Count);
        Assert.Equal([true, true, false, false, false], items.Select(i => i.IsEnabled));
        window.Close();
    }

    [AvaloniaFact]
    public void F2_StartsRename_WithFocusedTextBox()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.Select(s.Personal);
        Dispatcher.UIThread.RunJobs();
        var tree = Named<TreeView>(view, "FolderTree");
        tree.GetVisualDescendants().OfType<TreeViewItem>().First(i => i.IsSelected).Focus();

        window.KeyPressQwerty(PhysicalKey.F2, RawInputModifiers.None);
        Dispatcher.UIThread.RunJobs();

        Assert.True(s.Node(s.Personal).IsEditing);
        var box = tree.GetVisualDescendants().OfType<TextBox>().Single(b => b.IsVisible);
        Assert.True(box.IsFocused);
        window.Close();
    }

    [AvaloniaFact]
    public void CtrlF_FocusesSearch()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Named<Button>(view, "LockButton").Focus();
        Assert.False(Named<TextBox>(view, "SearchBox").IsFocused);

        var command = window.PlatformSettings?.HotkeyConfiguration.CommandModifiers ?? KeyModifiers.Control;
        var raw = command == KeyModifiers.Meta ? RawInputModifiers.Meta : RawInputModifiers.Control;
        window.KeyPressQwerty(PhysicalKey.F, raw);
        Dispatcher.UIThread.RunJobs();

        Assert.True(Named<TextBox>(view, "SearchBox").IsFocused);
        window.Close();
    }

    [AvaloniaFact]
    public void DeleteKey_OnEntryList_OpensDeleteConfirmation()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        var list = Named<ListBox>(view, "EntryList");
        list.Focus();
        Assert.False(Named<Border>(view, "DeleteEntryDialog").IsVisible);

        window.KeyPressQwerty(PhysicalKey.Delete, RawInputModifiers.None);
        Dispatcher.UIThread.RunJobs();

        Assert.True(Named<Border>(view, "DeleteEntryDialog").IsVisible);
        window.Close();
    }

    [AvaloniaFact]
    public void EnterKey_OnEntryList_OpensEditor()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        Named<ListBox>(view, "EntryList").Focus();

        window.KeyPressQwerty(PhysicalKey.Enter, RawInputModifiers.None);
        Dispatcher.UIThread.RunJobs();

        Assert.NotNull(s.Vm.Editor);
        Assert.Equal("GitHub", s.Vm.Editor!.Title);
        window.Close();
    }

    [AvaloniaFact]
    public void TypeToSearch_FromEntryList_FillsSearchBox()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        var list = Named<ListBox>(view, "EntryList");
        var item = list.GetVisualDescendants().OfType<ListBoxItem>().First();
        item.Focus();
        Dispatcher.UIThread.RunJobs();
        var search = Named<TextBox>(view, "SearchBox");

        window.KeyTextInput("g");
        Dispatcher.UIThread.RunJobs();

        Assert.True(search.IsFocused);
        Assert.Equal("g", search.Text);
        Assert.True(s.Vm.IsSearching);
        Assert.Equal(["GitHub", "Staging", "Wiki"], s.Vm.Entries.Select(e => e.Title));
        window.Close();
    }

    [AvaloniaFact]
    public void VaultMenu_HasExitItem()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var vaultMenu = Named<Menu>(view, "MainMenu").Items.OfType<MenuItem>()
            .First(i => (i.Header as string) == "Хранилище");
        Assert.Contains(vaultMenu.Items.OfType<MenuItem>(), i => (i.Header as string) == "Выход");
        Assert.Same(s.Vm.ExitCommand, vaultMenu.Items.OfType<MenuItem>().First(i => (i.Header as string) == "Выход").Command);
        window.Close();
    }
}
