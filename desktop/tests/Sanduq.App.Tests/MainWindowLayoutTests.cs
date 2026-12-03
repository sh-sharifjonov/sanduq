using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Presenters;
using Avalonia.Controls.Primitives;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.LogicalTree;
using Avalonia.Media;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

/// <summary>Главное окно по UI.md §2: колонки, множественный выбор, «Вид»/«Справка».</summary>
public sealed class MainWindowTableAndMenuTests
{
    [Fact]
    public void TreeRoot_IsLabelledSanduq()
    {
        using var s = new MainScreen();
        Assert.Equal("Sanduq", Strings.AllEntries);
        Assert.Equal("Sanduq", s.Vm.ListTitle);
    }

    [Fact]
    public void Columns_DefaultToAllFive_WithDefaultWidths()
    {
        using var s = new MainScreen();
        Assert.Equal(["title", "username", "password", "url", "updated"], s.Vm.Columns.Select(c => c.Key));
        Assert.All(s.Vm.Columns, c => Assert.True(c.IsVisible));
        Assert.Equal(EntryColumnKeys.DefaultWidth("title"), s.Vm.TitleColumn.Width);
    }

    [Fact]
    public void TitleColumn_CannotBeHidden()
    {
        using var s = new MainScreen();
        s.Vm.TitleColumn.IsVisible = false;
        Assert.True(s.Vm.TitleColumn.IsVisible);
    }

    [Fact]
    public async Task ColumnChanges_ArePersisted_AndRestoredByNewViewModel()
    {
        using var s = new MainScreen();
        s.Vm.UrlColumn.IsVisible = false;
        s.Vm.UsernameColumn.Width = 333;
        await s.Vm.SaveColumnsAsync();

        var onDisk = new JsonSettingsService(Path.Combine(s.App.Paths.ConfigDir, JsonSettingsService.FileName),
            new PrivateFileSystem(useUnixModes: false));
        Assert.False(onDisk.Current.EntryColumns.Single(c => c.Key == "url").Visible);
        Assert.Equal(333, onDisk.Current.EntryColumns.Single(c => c.Key == "username").Width);

        var again = s.App.Get<VaultViewModel>();
        Assert.False(again.UrlColumn.IsVisible);
        Assert.Equal(333, again.UsernameColumn.Width);
    }

    [Fact]
    public void ColumnWidth_IsClamped()
    {
        using var s = new MainScreen();
        s.Vm.UsernameColumn.Width = 1;
        Assert.Equal(EntryColumnKeys.MinWidth, s.Vm.UsernameColumn.Width);
        s.Vm.UsernameColumn.Width = 99999;
        Assert.Equal(EntryColumnKeys.MaxWidth, s.Vm.UsernameColumn.Width);
    }

    [Fact]
    public void Settings_Normalize_DropsUnknownAndDuplicateColumns_AndKeepsTitleVisible()
    {
        var settings = new AppSettings
        {
            EntryColumns = [new("title", false, 5), new("bogus", true, 100), new("url", true, 150), new("url", false, 90)],
        }.Normalize();

        Assert.Equal(["title", "url"], settings.EntryColumns.Select(c => c.Key));
        Assert.True(settings.EntryColumns[0].Visible);
        Assert.Equal(EntryColumnKeys.MinWidth, settings.EntryColumns[0].Width);
        Assert.Equal(150, settings.EntryColumns[1].Width);
        Assert.Equal(5, EntryColumnKeys.Resolve(settings.EntryColumns).Count);
    }

    [Fact]
    public void SortHeaders_ShowArrowOnSortedColumn()
    {
        using var s = new MainScreen();
        s.Vm.SortByCommand.Execute(EntrySortColumn.Url);
        Assert.Contains(s.Vm.UrlColumn.Label, s.Vm.UrlColumn.Header);
        Assert.NotEqual(s.Vm.UrlColumn.Label, s.Vm.UrlColumn.Header);
        Assert.Equal(s.Vm.TitleColumn.Label, s.Vm.TitleColumn.Header);
    }

    [Fact]
    public void Rows_AlternateFlag()
    {
        using var s = new MainScreen();
        Assert.Equal([false, true, false, true, false, true], s.Vm.Entries.Select(e => e.IsAlternate));
    }

    [Fact]
    public void MultiSelection_HidesDetails_AndSummarises()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        Assert.NotNull(s.Vm.Details);

        s.Vm.UpdateSelection([.. s.Vm.Entries.Take(3)]);

        Assert.True(s.Vm.HasMultiSelection);
        Assert.Equal(3, s.Vm.SelectedEntries.Count);
        Assert.Null(s.Vm.Details);
        Assert.Contains("3", s.Vm.NoSelectionText);
    }

    [Fact]
    public async Task MultiSelection_Delete_RemovesAllSelected_AfterConfirmation()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        s.Vm.UpdateSelection([.. s.Vm.Entries.Where(e => e.Id == s.GitHub || e.Id == s.Bank || e.Id == s.Wiki)]);

        s.Vm.RequestDeleteEntryCommand.Execute(null);
        Assert.Equal(3, s.Vm.PendingEntryDelete!.EntryIds.Count);
        await s.Vm.ConfirmDeleteEntryCommand.ExecuteAsync(null);

        Assert.Equal(["Jira", "Prod", "Staging"], s.ListTitles().Order());
        var disk = await s.ReopenFromDiskAsync();
        Assert.Null(disk.Data.Find(s.GitHub));
        Assert.Null(disk.Data.Find(s.Bank));
        Assert.NotNull(disk.Data.Find(s.Jira));
    }

    [Fact]
    public async Task MultiSelection_Move_MovesAllSelected()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        var chosen = s.Vm.Entries.Where(e => e.Id == s.GitHub || e.Id == s.Wiki).ToList();
        s.Vm.UpdateSelection(chosen);

        s.Vm.RequestMoveEntryCommand.Execute(chosen[0]);
        var dialog = s.Vm.MoveDialog!;
        dialog.Selected = dialog.Targets.Single(t => t.FolderId == s.Personal);
        await s.Vm.ConfirmMoveCommand.ExecuteAsync(null);

        var disk = await s.ReopenFromDiskAsync();
        Assert.Equal(s.Personal, disk.Data.Find(s.GitHub)!.FolderId);
        Assert.Equal(s.Personal, disk.Data.Find(s.Wiki)!.FolderId);
        Assert.Equal(s.Dev, disk.Data.Find(s.Jira)!.FolderId);
    }

    [AvaloniaFact]
    public async Task SetTheme_AppliesAndPersists()
    {
        using var s = new MainScreen();
        await s.Vm.SetThemeCommand.ExecuteAsync(AppTheme.Dark);

        Assert.True(s.Vm.IsThemeDark);
        Assert.False(s.Vm.IsThemeSystem);
        Assert.Equal(AppTheme.Dark, s.App.Get<IThemeService>().Applied);
        Assert.Equal(AppTheme.Dark, s.App.Get<ISettingsService>().Current.Theme);
    }

    [Fact]
    public void About_OpensAndCloses_WithVersion()
    {
        using var s = new MainScreen();
        s.Vm.ShowAboutCommand.Execute(null);
        Assert.True(s.Vm.IsAboutOpen);
        Assert.Contains(VaultViewModel.AppVersion, s.Vm.VersionText);
        s.Vm.CloseAboutCommand.Execute(null);
        Assert.False(s.Vm.IsAboutOpen);
    }
}

public sealed class MainWindowLayoutHeadlessTests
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
        root.GetVisualDescendants().OfType<T>().Concat(((ILogical)root).GetLogicalDescendants().OfType<T>())
            .First(c => c.Name == name);

    private static readonly string[] MenuOrder = ["Хранилище", "Правка", "Запись", "Папки", "Вид", "Сервис", "Справка"];

    [AvaloniaFact]
    public void InWindowMenu_HasExactlyTheSpecifiedTopLevelItems()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Assert.Equal(MenuOrder, Named<Menu>(view, "MainMenu").Items.OfType<MenuItem>().Select(i => i.Header as string));
        window.Close();
    }

    [AvaloniaFact]
    public void NativeMenu_HasExactlyTheSpecifiedTopLevelItems()
    {
        using var s = new MainScreen();
        var menu = VaultView.BuildNativeMenu(s.Vm);
        Assert.Equal(MenuOrder, menu.Items.OfType<NativeMenuItem>().Select(i => i.Header));
    }

    [AvaloniaFact]
    public void ServiceMenu_AndToolbar_ExposeGenerator()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        Assert.Same(s.Vm.OpenGeneratorCommand, Named<MenuItem>(view, "GeneratorMenuItem").Command);
        var button = Named<Button>(view, "GeneratorButton");
        Assert.Same(s.Vm.OpenGeneratorCommand, button.Command);
        Assert.Contains("Ctrl+G", ToolTip.GetTip(button)!.ToString());
        var native = VaultView.BuildNativeMenu(s.Vm).Items.OfType<NativeMenuItem>().Single(i => i.Header == "Сервис");
        Assert.Contains(native.Menu!.Items.OfType<NativeMenuItem>(), i => ReferenceEquals(i.Command, s.Vm.OpenGeneratorCommand));
        window.Close();
    }

    [AvaloniaFact]
    public void ViewMenu_HasThemeColumnsAndDetailsPanel_AndHelpHasAbout()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        var viewMenu = Named<MenuItem>(view, "ViewMenu");
        Assert.Equal(["Тема", "Колонки", "Панель просмотра"], viewMenu.Items.OfType<MenuItem>().Select(i => i.Header as string));
        Assert.Same(s.Vm.SetThemeCommand, Named<MenuItem>(view, "ThemeDarkItem").Command);
        Assert.Same(s.Vm.ShowAboutCommand, Named<MenuItem>(view, "AboutMenuItem").Command);

        var native = VaultView.BuildNativeMenu(s.Vm).Items.OfType<NativeMenuItem>().Single(i => i.Header == "Вид");
        Assert.Equal(["Тема", "Колонки", "Панель просмотра"], native.Menu!.Items.OfType<NativeMenuItem>().Select(i => i.Header));
        window.Close();
    }

    [AvaloniaFact]
    public void ColumnMenuCheckbox_HidesColumnInTable()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var header = Named<StackPanel>(view, "ColumnHeaders");
        Assert.Equal(5, header.Children.Count(c => c.IsVisible));

        Named<MenuItem>(view, "ColUrlItem").IsChecked = false;
        Dispatcher.UIThread.RunJobs();

        Assert.False(s.Vm.UrlColumn.IsVisible);
        Assert.False(header.Children[3].IsVisible);
        window.Close();
    }

    [AvaloniaFact]
    public void DetailsPanel_CanBeHiddenAndRestored()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var pane = Named<Border>(view, "DetailsPane");
        var splitter = Named<GridSplitter>(view, "DetailsSplitter");
        var grid = Named<Grid>(view, "RightGrid");
        Assert.True(pane.IsVisible && splitter.IsVisible);

        Named<MenuItem>(view, "DetailsPanelMenuItem").IsChecked = false;
        Dispatcher.UIThread.RunJobs();
        Assert.False(s.Vm.IsDetailsPanelVisible);
        Assert.False(pane.IsVisible);
        Assert.False(splitter.IsVisible);
        Assert.Equal(0, grid.RowDefinitions[2].Height.Value);

        s.Vm.ToggleDetailsPanelCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.True(pane.IsVisible);
        Assert.True(grid.RowDefinitions[2].Height.Value >= 120);
        window.Close();
    }

    [AvaloniaFact]
    public void Details_ShowTagsAsChips_AndPaneScrolls()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();

        var chips = view.GetVisualDescendants().OfType<Border>().Where(b => b.Classes.Contains("tagchip")).ToList();
        Assert.Equal(["#2fa", "#dev"], chips.Select(c => ((TextBlock)c.Child!).Text).Order());
        Assert.All(chips, c => Assert.True(c.Bounds.Height > 0 && c.Bounds.Width > 0));
        var scroll = Named<ContentControl>(view, "DetailsHost").GetVisualDescendants().OfType<ScrollViewer>()
            .First(sv => sv.IsEffectivelyVisible);
        Assert.Equal(ScrollBarVisibility.Auto, scroll.VerticalScrollBarVisibility);
        window.Close();
    }

    [AvaloniaFact]
    public void MultiSelectInList_DrivesViewModel_AndSummaryReplacesDetails()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var list = Named<ListBox>(view, "EntryList");
        Assert.Equal(SelectionMode.Multiple, list.SelectionMode);

        list.SelectedItems!.Add(s.Vm.Entries[0]);
        list.SelectedItems.Add(s.Vm.Entries[1]);
        Dispatcher.UIThread.RunJobs();

        Assert.Equal(2, s.Vm.SelectedEntries.Count);
        Assert.True(s.Vm.HasMultiSelection);
        Assert.Contains("2", Named<TextBlock>(view, "NoSelectionText").Text);
        window.Close();
    }

    [AvaloniaFact]
    public void ContextMenu_HasAllRowActions()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var row = Named<ListBox>(view, "EntryList").GetVisualDescendants().OfType<StackPanel>()
            .First(p => p.ContextMenu is not null);

        var items = row.ContextMenu!.Items.OfType<MenuItem>().ToList();
        Assert.Equal(7, items.Count);
        Assert.Equal(["Копировать логин", "Копировать пароль", "Копировать URL"], items.Take(3).Select(i => i.Header as string));
        window.Close();
    }

    [AvaloniaTheory]
    [InlineData(true)]
    [InlineData(false)]
    public void SelectedRow_UsesSelBrush_FocusedAndUnfocused(bool focused)
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var list = Named<ListBox>(view, "EntryList");
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        var item = list.GetVisualDescendants().OfType<ListBoxItem>().First(i => i.IsSelected);
        if (focused) item.Focus();
        else Named<TextBox>(view, "SearchBox").Focus();
        Dispatcher.UIThread.RunJobs();

        var presenter = item.GetVisualDescendants().OfType<ContentPresenter>().First(p => p.Name == "PART_ContentPresenter");
        var sel = (ISolidColorBrush)view.FindResource(view.ActualThemeVariant, "SelBrush")!;
        Assert.Equal(sel.Color, ((ISolidColorBrush)presenter.Background!).Color);
        window.Close();
    }

    [AvaloniaFact]
    public void CheckedRevealToggle_UsesAccentSoft_NotGrey()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        var toggle = Named<ToggleButton>(view, "RevealButton");
        toggle.IsChecked = true;
        Dispatcher.UIThread.RunJobs();

        var presenter = toggle.GetVisualDescendants().OfType<ContentPresenter>().First(p => p.Name == "PART_ContentPresenter");
        var soft = (ISolidColorBrush)view.FindResource(view.ActualThemeVariant, "AccentSoftBrush")!;
        Assert.Equal(soft.Color, ((ISolidColorBrush)presenter.Background!).Color);
        window.Close();
    }

    [AvaloniaFact]
    public void DetailsPane_WithoutSingleEntry_ShowsOnlySummary()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        Assert.True(Named<Border>(view, "DetailsAvatar").IsVisible);
        Assert.True(Named<StackPanel>(view, "DetailsTabs").IsVisible);

        s.Vm.UpdateSelection(s.Vm.Entries.Take(3).ToList());
        Dispatcher.UIThread.RunJobs();
        Assert.False(Named<Border>(view, "DetailsAvatar").IsVisible);
        Assert.False(Named<StackPanel>(view, "DetailsTabs").IsVisible);
        Assert.True(Named<TextBlock>(view, "NoSelectionText").IsVisible);
        Assert.Equal(s.Vm.SelectionSummary, Named<TextBlock>(view, "NoSelectionText").Text);
        window.Close();
    }

    [AvaloniaFact]
    public void UncheckedRevealToggle_UsesButtonToken_NotFluentGrey()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();
        var toggle = Named<ToggleButton>(view, "RevealButton");
        Assert.False(toggle.IsChecked);

        var presenter = toggle.GetVisualDescendants().OfType<ContentPresenter>().First(p => p.Name == "PART_ContentPresenter");
        var button = (ISolidColorBrush)view.FindResource(view.ActualThemeVariant, "ButtonBackground")!;
        Assert.Equal(button.Color, ((ISolidColorBrush)presenter.Background!).Color);
        window.Close();
    }

    [AvaloniaFact]
    public void TableCells_LineUpWithColumnHeaders()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Dispatcher.UIThread.RunJobs();
        var headers = Named<StackPanel>(view, "ColumnHeaders").Children.Where(c => c.IsVisible).ToList();
        var row = Named<ListBox>(view, "EntryList").GetVisualDescendants().OfType<ListBoxItem>().First();
        var cells = row.GetVisualDescendants().OfType<TextBlock>().Where(t => t.Classes.Contains("cell") && t.IsVisible).ToList();

        Assert.Equal(headers.Count, cells.Count);
        for (var i = 0; i < cells.Count; i++)
        {
            var h = headers[i].TranslatePoint(default, view)!.Value.X;
            var c = cells[i].TranslatePoint(default, view)!.Value.X;
            // Первая колонка: текст смещён вправо на плитку-букву (20 + отступы ≈ 26 px), остальные — строго под заголовком.
            var expected = i == 0 ? 26 : 0;
            Assert.InRange(c - h - expected, -3, 3);
        }
        window.Close();
    }

    [AvaloniaFact]
    public void About_ShowsOverlayWithVersion_AndPrimaryButtonIsSemiBold()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Assert.False(Named<Border>(view, "AboutOverlay").IsVisible);

        s.Vm.ShowAboutCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        Assert.True(Named<Border>(view, "AboutOverlay").IsVisible);
        Assert.Contains(VaultViewModel.AppVersion, Named<TextBlock>(view, "AboutVersionText").Text);
        Assert.Equal(FontWeight.SemiBold, Named<Button>(view, "CloseAboutButton").FontWeight);
        window.Close();
    }

    [AvaloniaFact]
    public void DoubleClickOnRow_OpensEntryEditor()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        var item = Named<ListBox>(view, "EntryList").GetVisualDescendants().OfType<ListBoxItem>().First();
        var p = item.TranslatePoint(new Point(30, 10), window)!.Value;

        window.MouseDown(p, MouseButton.Left);
        window.MouseUp(p, MouseButton.Left);
        window.MouseDown(p, MouseButton.Left, RawInputModifiers.None);
        window.MouseUp(p, MouseButton.Left);
        Dispatcher.UIThread.RunJobs();

        Assert.NotNull(s.Vm.Editor);
        window.Close();
    }
}
