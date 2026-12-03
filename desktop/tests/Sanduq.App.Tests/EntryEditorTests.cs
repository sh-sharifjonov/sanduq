using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;
using Sanduq.Core.Crypto;
using Sanduq.Core.Model;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

public sealed class EntryEditorViewModelTests
{
    private static EntryEditorViewModel OpenNew(MainScreen s)
    {
        s.Vm.NewEntryCommand.Execute(null);
        return Assert.IsType<EntryEditorViewModel>(s.Vm.Editor);
    }

    [Fact]
    public async Task NewEntry_InCurrentFolder_IsAdded_Saved_AndSelected()
    {
        using var s = new MainScreen();
        s.Select(s.Dev);
        var saved = 0;
        s.App.Session.Saved += (_, _) => saved++;

        var editor = OpenNew(s);
        Assert.True(editor.IsNew);
        Assert.Equal(s.Dev, editor.SelectedFolder.Id);   // по умолчанию — текущая папка
        editor.Title = "  Новый сайт ";
        editor.Username = "me";
        editor.Password = "p@ss-1";
        editor.Url = "example.com";
        editor.Notes = "заметка";
        editor.TagInput = "Web";
        await editor.SaveCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.Editor);
        Assert.Equal(1, saved);
        Assert.Equal("Новый сайт", s.Vm.SelectedEntry?.Title);
        Assert.Equal("Новый сайт", s.Vm.Details?.Title);
        Assert.Equal(7, s.Vm.AllEntriesCount);
        using var reopened = await s.ReopenFromDiskAsync();
        var e = Assert.Single(reopened.Data.Entries, x => x.Title == "Новый сайт");
        Assert.Equal((s.Dev, "me", "p@ss-1", "example.com", "заметка"), (e.FolderId, e.Username, e.Password, e.Url, e.Notes));
        Assert.Equal(["web"], e.Tags);
    }

    [Fact]
    public async Task EmptyTitle_ShowsError_AndCreatesNothing()
    {
        using var s = new MainScreen();
        var editor = OpenNew(s);
        editor.Title = "   ";
        editor.Password = "x";

        await editor.SaveCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorTitleRequired, editor.TitleError);
        Assert.Same(editor, s.Vm.Editor);
        Assert.Equal(6, s.Vm.AllEntriesCount);
        editor.Title = "ok";
        Assert.Null(editor.TitleError);   // ошибка уходит при вводе
    }

    [Fact]
    public async Task EditEntry_UpdatesFields_KeepsId_AndSaves()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);

        s.Vm.EditEntryCommand.Execute(null);
        var editor = Assert.IsType<EntryEditorViewModel>(s.Vm.Editor);
        Assert.False(editor.IsNew);
        Assert.Equal("GitHub", editor.Title);
        Assert.Equal(MainScreen.SecretPassword, editor.Password);
        Assert.Equal(["2fa", "dev"], editor.Tags);
        Assert.Equal(s.Work, editor.SelectedFolder.Id);

        editor.Title = "GitHub 2";
        editor.RemoveTagCommand.Execute("2fa");
        editor.SelectedFolder = editor.Folders.Single(f => f.Id == s.Personal);
        await editor.SaveCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.Editor);
        Assert.Equal(s.GitHub, s.Vm.SelectedEntry?.Id);   // та же запись, выбрана; «Все записи» её не скрывают
        Assert.Null(s.Vm.SelectedFolder);
        using var reopened = await s.ReopenFromDiskAsync();
        var e = reopened.Data.Find(s.GitHub)!;
        Assert.Equal(("GitHub 2", s.Personal), (e.Title, e.FolderId));
        Assert.Equal(["dev"], e.Tags);
        Assert.Equal(6, reopened.Data.Entries.Count);
    }

    [Fact]
    public async Task Cancel_ClosesEditor_WithoutChanges()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        s.Vm.EditEntryCommand.Execute(null);
        s.Vm.Editor!.Title = "changed";

        s.Vm.Editor.CancelCommand.Execute(null);

        Assert.Null(s.Vm.Editor);
        Assert.Equal("GitHub", s.Vm.Details?.Title);
        await Task.CompletedTask;
    }

    [Fact]
    public async Task DeleteEntry_AsksConfirmation_ThenDeletesAndSaves()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);

        s.Vm.RequestDeleteEntryCommand.Execute(null);
        Assert.Equal(string.Format(Strings.DeleteEntryQuestion, "GitHub"), s.Vm.PendingEntryDelete!.Message);
        s.Vm.CancelDeleteEntryCommand.Execute(null);
        Assert.Null(s.Vm.PendingEntryDelete);
        Assert.Equal(6, s.Vm.AllEntriesCount);

        s.Vm.RequestDeleteEntryCommand.Execute(null);
        await s.Vm.ConfirmDeleteEntryCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.PendingEntryDelete);
        Assert.Equal(5, s.Vm.AllEntriesCount);
        Assert.DoesNotContain("GitHub", s.ListTitles());
        Assert.Null(s.Vm.Details);
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Null(reopened.Data.Find(s.GitHub));
    }

    [Fact]
    public async Task TagLongerThan32_ShowsError_AndKeepsEditorOpen()
    {
        using var s = new MainScreen();
        var editor = OpenNew(s);
        editor.Title = "T";
        editor.TagInput = new string('x', VaultEntry.MaxTagLength + 1);

        editor.AddTagCommand.Execute(null);

        Assert.Equal(string.Format(Strings.ErrorTagTooLong, VaultEntry.MaxTagLength), editor.ErrorMessage);
        Assert.Empty(editor.Tags);
        await editor.SaveCommand.ExecuteAsync(null);   // непринятый тег при сохранении — та же ошибка ядра
        Assert.Equal(string.Format(Strings.ErrorTagTooLong, VaultEntry.MaxTagLength), editor.ErrorMessage);
        Assert.Same(editor, s.Vm.Editor);
        Assert.Equal(6, s.Vm.AllEntriesCount);
    }

    [Fact]
    public async Task UnknownFolder_ShowsError_AndKeepsEditorOpen()
    {
        using var s = new MainScreen();
        s.Select(s.Personal);
        var editor = OpenNew(s);
        editor.Title = "T";
        s.Vault.Data.DeleteFolder(s.Personal);   // папку удалили (например, синком), пока форма открыта

        await editor.SaveCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorEditorFolderNotFound, editor.ErrorMessage);
        Assert.Same(editor, s.Vm.Editor);
        Assert.Equal(6, s.Vm.AllEntriesCount);
    }

    [Fact]
    public async Task SavedEntry_HiddenByFilters_ResetsThem_AndIsSelected()
    {
        using var s = new MainScreen();
        s.Select(s.Personal);
        s.Vm.SearchQuery = "bank";
        var editor = OpenNew(s);
        editor.Title = "Zeta";
        editor.SelectedFolder = editor.Folders.Single(f => f.Id == s.Work);

        await editor.SaveCommand.ExecuteAsync(null);

        Assert.Equal("", s.Vm.SearchQuery);
        Assert.Equal(s.Work, s.Vm.SelectedFolder?.Id);
        Assert.Equal("Zeta", s.Vm.SelectedEntry?.Title);
    }

    [Fact]
    public void Folders_AreOfferedAsTree_WithRoot()
    {
        using var s = new MainScreen();
        var editor = OpenNew(s);
        Assert.Equal(["", s.Personal, s.Work, s.Dev, s.Servers], editor.Folders.Select(f => f.Id));
        Assert.Equal([0, 1, 1, 2, 3], editor.Folders.Select(f => f.Depth));
    }

    [Fact]
    public void LeavingScreen_ClosesEditor()
    {
        using var s = new MainScreen();
        OpenNew(s);
        s.Vm.OnNavigatedFrom();   // блокировка / уход с экрана хранилища
        Assert.Null(s.Vm.Editor);
    }
}

public sealed class PasswordGeneratorViewModelTests
{
    [Fact]
    public void Use_InsertsGeneratedPassword_IntoEditor_AndClosesPopover()
    {
        using var s = new MainScreen();
        s.Vm.NewEntryCommand.Execute(null);
        var editor = s.Vm.Editor!;
        editor.IsGeneratorOpen = true;
        var gen = editor.Generator;
        gen.LengthValue = 32;
        gen.Symbols = false;
        var expected = gen.Generated;

        Assert.Equal(32, expected.Length);
        Assert.DoesNotContain(expected, c => PasswordGenerator.SymbolChars.Contains(c));
        gen.UseCommand.Execute(null);

        Assert.Equal(expected, editor.Password);
        Assert.False(editor.IsGeneratorOpen);
        Assert.Equal("", gen.Generated);   // не хранится после закрытия
    }

    [Fact]
    public void Options_AreApplied_AndEntropyMatchesCore()
    {
        var gen = new PasswordGeneratorViewModel(_ => { });
        gen.LengthValue = 12;
        gen.Uppercase = false;
        gen.Digits = false;
        gen.Symbols = false;
        gen.ExcludeSimilar = true;

        Assert.Equal(12, gen.Generated.Length);
        Assert.All(gen.Generated, c => Assert.Contains(c, PasswordGenerator.LowercaseChars.Replace("l", "")));
        Assert.Equal(PasswordGenerator.EntropyBits(gen.Options), gen.EntropyBits);
        Assert.Contains("бит", gen.EntropyText);
    }

    [Fact]
    public void ExcludeSimilar_NeverProducesLookAlikes()
    {
        var gen = new PasswordGeneratorViewModel(_ => { }) { LengthValue = 128, ExcludeSimilar = true };
        for (var i = 0; i < 20; i++)
        {
            gen.RegenerateCommand.Execute(null);
            Assert.DoesNotContain(gen.Generated, c => PasswordGenerator.SimilarChars.Contains(c));
        }
    }

    [Fact]
    public void Regenerate_GivesNewPassword()
    {
        var gen = new PasswordGeneratorViewModel(_ => { });
        var first = gen.Generated;
        gen.RegenerateCommand.Execute(null);
        Assert.NotEqual(first, gen.Generated);
    }

    [Theory]
    [InlineData(1, 8)]
    [InlineData(500, 128)]
    public void Length_IsClamped_To8To128(double value, int expected)
    {
        var gen = new PasswordGeneratorViewModel(_ => { }) { LengthValue = value };
        Assert.Equal(expected, gen.Length);
        Assert.Equal(expected, gen.Generated.Length);
    }

    [Fact]
    public void NoCharacterSet_ShowsMessage_AndDisablesUse()
    {
        var used = false;
        var gen = new PasswordGeneratorViewModel(_ => used = true);
        gen.Lowercase = gen.Uppercase = gen.Digits = gen.Symbols = false;

        Assert.Equal(Strings.GenNoSets, gen.ErrorMessage);
        Assert.False(gen.UseCommand.CanExecute(null));
        gen.UseCommand.Execute(null);
        Assert.False(used);
        gen.Digits = true;
        Assert.Null(gen.ErrorMessage);
        Assert.True(gen.UseCommand.CanExecute(null));
    }
}

public sealed class EditorShortcutsTests
{
    [Theory]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Control, true)]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Meta, false)]
    [InlineData(CommandModifierKey.Meta, KeyModifiers.Meta, true)]
    [InlineData(CommandModifierKey.Meta, KeyModifiers.Control, false)]
    public void NewEntry_UsesPlatformModifier(CommandModifierKey platform, KeyModifiers pressed, bool expected)
    {
        var shortcuts = new KeyboardShortcuts(platform);
        Assert.Equal(expected, shortcuts.IsNewEntry(Key.N, pressed));
        Assert.False(shortcuts.IsNewEntry(Key.M, pressed));
    }

    [Fact]
    public void DeleteEnterRename_NoModifiers()
    {
        var shortcuts = new KeyboardShortcuts(CommandModifierKey.Control);
        Assert.True(shortcuts.IsDeleteEntry(Key.Delete, KeyModifiers.None));
        Assert.False(shortcuts.IsDeleteEntry(Key.Delete, KeyModifiers.Control));
        Assert.True(shortcuts.IsOpenEntry(Key.Enter, KeyModifiers.None));
        Assert.True(shortcuts.IsOpenEntry(Key.Return, KeyModifiers.None));
        Assert.False(shortcuts.IsOpenEntry(Key.Enter, KeyModifiers.Control));
        Assert.True(shortcuts.IsRename(Key.F2, KeyModifiers.None));
        Assert.False(shortcuts.IsRename(Key.F2, KeyModifiers.Control));
    }

    [Theory]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Control, true)]
    [InlineData(CommandModifierKey.Meta, KeyModifiers.Meta, true)]
    [InlineData(CommandModifierKey.Control, KeyModifiers.Meta, false)]
    public void Generator_UsesPlatformModifier(CommandModifierKey platform, KeyModifiers pressed, bool expected)
    {
        var shortcuts = new KeyboardShortcuts(platform);
        Assert.Equal(expected, shortcuts.IsGenerator(Key.G, pressed));
    }
}

public sealed class EntryEditorHeadlessTests
{
    private static Window? GeneratorWindow(MainScreen s) => ((AvaloniaDialogService)s.App.Get<IDialogService>()).GeneratorWindow;

    [AvaloniaFact]
    public void EditorDialog_OpensAsWindow_AndEscClosesIt()
    {
        using var s = new MainScreen();
        var (window, _) = Show(s);
        s.Vm.NewEntryCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        var dialog = Assert.IsType<EntryEditorWindow>(EditorWindow(s));
        Assert.True(dialog.IsVisible);
        Assert.Same(s.Vm.Editor, dialog.DataContext);
        Assert.Empty(window.GetVisualDescendants().OfType<EntryEditorView>());   // поверх экрана ничего нет

        dialog.KeyPressQwerty(PhysicalKey.Escape, RawInputModifiers.None);
        Dispatcher.UIThread.RunJobs();
        Assert.Null(s.Vm.Editor);
        Assert.Null(EditorWindow(s));
    }

    [AvaloniaFact]
    public void ClosingDialogWindow_CancelsEditor()
    {
        using var s = new MainScreen();
        Show(s);
        s.Vm.NewEntryCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        EditorWindow(s)!.Close();
        Dispatcher.UIThread.RunJobs();
        Assert.Null(s.Vm.Editor);
    }

    [AvaloniaFact]
    public async Task CtrlS_InDialog_Saves()
    {
        using var s = new MainScreen();
        Show(s);
        s.Vm.NewEntryCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        var dialog = EditorWindow(s)!;
        Named<TextBox>(dialog, "TitleBox").Text = "Ctrl+S";

        dialog.KeyPressQwerty(PhysicalKey.S, RawInputModifiers.Control);
        for (var i = 0; i < 50 && s.Vm.Editor is not null; i++)
        {
            await Task.Delay(20);
            Dispatcher.UIThread.RunJobs();
        }
        Assert.Null(s.Vm.Editor);
        Assert.Contains(s.Vault.Data.Entries, e => e.Title == "Ctrl+S");
    }

    [Fact]
    public void NewEntry_GetsGeneratedPassword_EditExistingKeepsOwn()
    {
        using var s = new MainScreen();
        s.Vm.NewEntryCommand.Execute(null);
        var editor = s.Vm.Editor!;
        Assert.Equal(20, editor.Password.Length);
        Assert.False(editor.Generator.HasPassword);   // сгенерированное не остаётся в панели

        editor.CancelCommand.Execute(null);
        s.SelectEntry(s.GitHub);
        s.Vm.EditEntryCommand.Execute(null);
        Assert.Equal(MainScreen.SecretPassword, s.Vm.Editor!.Password);
    }

    [Fact]
    public void EmbeddedGenerator_RespectsOptions()
    {
        using var s = new MainScreen();
        s.Vm.NewEntryCommand.Execute(null);
        var editor = s.Vm.Editor!;
        var gen = editor.Generator;
        gen.Symbols = false;
        gen.Uppercase = false;
        gen.Digits = false;
        gen.LengthValue = 32;
        gen.RegenerateCommand.Execute(null);

        Assert.Equal(32, gen.Generated.Length);
        Assert.All(gen.Generated, c => Assert.InRange(c, 'a', 'z'));
        Assert.True(gen.EntropyBits > 100);
        gen.UseCommand.Execute(null);
        Assert.Equal(gen.Generated, editor.Password);
    }

    [AvaloniaFact]
    public void CtrlG_OpensGeneratorWindow_CopyGoesThroughSecureClipboard()
    {
        using var s = new MainScreen();
        var (window, _) = Show(s);
        Assert.Null(GeneratorWindow(s));

        window.KeyPressQwerty(PhysicalKey.G, RawInputModifiers.Control);
        Dispatcher.UIThread.RunJobs();
        var gw = Assert.IsType<GeneratorWindow>(GeneratorWindow(s));
        var gen = Assert.IsType<PasswordGeneratorViewModel>(gw.DataContext);
        Assert.True(gen.HasPassword);
        Assert.Equal(gen.Generated, Named<TextBlock>(gw, "GeneratedText").Text);

        Named<CheckBox>(gw, "SymbolsCheck").IsChecked = false;
        Dispatcher.UIThread.RunJobs();
        Assert.DoesNotContain(gen.Generated, c => !char.IsLetterOrDigit(c));

        var expected = gen.Generated;
        Named<Button>(gw, "CopyGeneratedButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();
        var call = Assert.Single(s.Clipboard.Calls);
        Assert.Equal(expected, call.Text);
        Assert.True(call.ClearAfter > TimeSpan.Zero);

        // Повторный Ctrl+G не плодит окна; Esc закрывает.
        window.KeyPressQwerty(PhysicalKey.G, RawInputModifiers.Control);
        Dispatcher.UIThread.RunJobs();
        Assert.Same(gw, GeneratorWindow(s));
        gw.KeyPressQwerty(PhysicalKey.Escape, RawInputModifiers.None);
        Dispatcher.UIThread.RunJobs();
        Assert.Null(GeneratorWindow(s));
    }

    [AvaloniaFact]
    public void OpenGeneratorCommand_OpensWindow_AndClosesWhenLeavingVault()
    {
        using var s = new MainScreen();
        Show(s);
        s.Vm.OpenGeneratorCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.NotNull(GeneratorWindow(s));

        s.Vm.OnNavigatedFrom();
        Dispatcher.UIThread.RunJobs();
        Assert.Null(GeneratorWindow(s));
    }

    private static (Window Window, VaultView View) Show(MainScreen s)
    {
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        Dispatcher.UIThread.RunJobs();
        return (window, Assert.Single(window.GetVisualDescendants().OfType<VaultView>()));
    }

    private static T Named<T>(Visual root, string name) where T : Control =>
        root.GetVisualDescendants().OfType<T>().Single(c => c.Name == name);

    /// <summary>Окно редактора (модальный диалог); <c>null</c> — закрыто.</summary>
    private static Window? EditorWindow(MainScreen s) => ((AvaloniaDialogService)s.App.Get<IDialogService>()).EditorWindow;

    [AvaloniaFact]
    public void CtrlN_OpensEditor_WithFocusedTitle()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        Assert.Null(EditorWindow(s));

        window.KeyPressQwerty(PhysicalKey.N, RawInputModifiers.Control);
        window.KeyReleaseQwerty(PhysicalKey.N, RawInputModifiers.Control);
        Dispatcher.UIThread.RunJobs();

        Assert.NotNull(s.Vm.Editor);
        var dialog = Assert.IsType<EntryEditorWindow>(EditorWindow(s));
        Assert.True(dialog.IsVisible);
        var title = Named<TextBox>(dialog, "TitleBox");
        Dispatcher.UIThread.RunJobs(DispatcherPriority.Background);
        Assert.Same(title, TopLevel.GetTopLevel(dialog)!.FocusManager!.GetFocusedElement());
        window.Close();
    }

    [AvaloniaFact]
    public void CtrlN_WithMetaModifier_DoesNothing_OnControlPlatform()
    {
        using var s = new MainScreen();
        var (window, _) = Show(s);

        window.KeyPressQwerty(PhysicalKey.N, RawInputModifiers.Meta);
        Dispatcher.UIThread.RunJobs();

        Assert.Null(s.Vm.Editor);
        window.Close();
    }

    [AvaloniaFact]
    public async Task PlusButton_OpensEditor_EmptyTitleShowsError_ThenSaveAddsEntry()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);

        Named<Button>(view, "NewEntryButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();
        var editor = Assert.IsType<EntryEditorViewModel>(s.Vm.Editor);

        await editor.SaveCommand.ExecuteAsync(null);
        Dispatcher.UIThread.RunJobs();
        var dialog = Assert.IsType<EntryEditorWindow>(EditorWindow(s));
        Assert.Equal(Strings.ErrorTitleRequired, Named<TextBlock>(dialog, "TitleErrorText").Text);
        Assert.True(Named<TextBlock>(dialog, "TitleErrorText").IsVisible);

        Named<TextBox>(dialog, "TitleBox").Text = "Через UI";
        await editor.SaveCommand.ExecuteAsync(null);
        Dispatcher.UIThread.RunJobs();

        Assert.Null(EditorWindow(s));
        Assert.Equal("Через UI", s.Vm.SelectedEntry?.Title);
        window.Close();
    }

    [AvaloniaFact]
    public void DetailsButtons_OpenEditor_AndDeleteConfirmation()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.SelectEntry(s.GitHub);
        Dispatcher.UIThread.RunJobs();

        Named<Button>(view, "EditEntryButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.Equal("GitHub", Named<TextBox>(EditorWindow(s)!, "TitleBox").Text);
        s.Vm.Editor!.CancelCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        Assert.False(Named<Border>(view, "DeleteEntryDialog").IsVisible);
        Named<Button>(view, "DeleteEntryButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.True(Named<Border>(view, "DeleteEntryDialog").IsVisible);
        Assert.Equal(s.Vm.PendingEntryDelete!.Message, Named<TextBlock>(view, "DeleteEntryMessage").Text);
        window.Close();
    }

    [AvaloniaFact]
    public void GeneratorButton_TogglesInlinePanel()
    {
        using var s = new MainScreen();
        var (window, view) = Show(s);
        s.Vm.NewEntryCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();

        var dialog = EditorWindow(s)!;
        Assert.False(Named<Border>(dialog, "GeneratorPanel").IsVisible);
        Named<Button>(dialog, "GeneratorButton").Command!.Execute(null);
        Dispatcher.UIThread.RunJobs();

        Assert.True(s.Vm.Editor!.IsGeneratorOpen);
        Assert.True(Named<Border>(dialog, "GeneratorPanel").IsVisible);
        Assert.NotEmpty(s.Vm.Editor.Generator.Generated);
        window.Close();
    }
}
