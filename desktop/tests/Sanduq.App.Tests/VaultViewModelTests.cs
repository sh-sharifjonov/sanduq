using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Core.Model;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>Буфер обмена для тестов: запоминает вызовы (значения в вывод не печатаются).</summary>
internal sealed class RecordingClipboard : ISecureClipboard
{
    public List<(string Text, TimeSpan ClearAfter)> Calls { get; } = [];

    /// <summary>Буфер недоступен (ОС отказала).</summary>
    public bool Fail { get; set; }

    public Task SetSecretAsync(string text, TimeSpan clearAfter)
    {
        if (Fail) return Task.FromException(new InvalidOperationException("clipboard unavailable"));
        Calls.Add((text, clearAfter));
        return Task.CompletedTask;
    }
}

/// <summary>Локальное хранилище, которое не может записать файл.</summary>
internal sealed class FailingStore : ILocalVaultStore
{
    public Task<string?> ReadVaultAsync(CancellationToken ct) => Task.FromResult<string?>(null);
    public Task WriteVaultAsync(string json, CancellationToken ct) => throw new IOException("disk full");
    public Task<SyncState> ReadStateAsync(CancellationToken ct) => Task.FromResult(SyncState.Empty);
    public Task WriteStateAsync(SyncState state, CancellationToken ct) => throw new IOException("disk full");
}

/// <summary>
/// Хранилище для тестов главного экрана:
/// Работа (GitHub, Staging) › Разработка (Jira) › Серверы (Prod); Личное (Bank); в корне — Wiki.
/// </summary>
internal sealed class MainScreen : IDisposable
{
    public const string SecretPassword = "s3cr3t-github";

    public TestApp App { get; }
    public RecordingClipboard Clipboard { get; } = new();
    public Vault Vault { get; }
    public VaultViewModel Vm { get; private set; } = null!;

    public string Work = "", Dev = "", Servers = "", Personal = "";
    public string GitHub = "", Staging = "", Jira = "", Prod = "", Bank = "", Wiki = "";

    public MainScreen(Action<IServiceCollection>? configure = null, Action<VaultData>? seed = null)
    {
        App = new TestApp(configure: services =>
        {
            services.AddSingleton<ISecureClipboard>(Clipboard);
            // Toast без UI-потока: обновления применяются сразу.
            services.AddSingleton(sp => new ToastViewModel(sp.GetRequiredService<TimeProvider>(), a => a()));
            configure?.Invoke(services);
        });
        Vault = Core.Vault.Create(TestApp.GoodPassword, TestApp.FastKdf);
        var d = Vault.Data;
        if (seed is not null) seed(d);
        else
        {
            Work = d.AddFolder("Работа").Id;
            Dev = d.AddFolder("Разработка", Work).Id;
            Servers = d.AddFolder("Серверы", Dev).Id;
            Personal = d.AddFolder("Личное").Id;
            GitHub = d.Add(new VaultEntry { Title = "GitHub", Username = "shuhrat", Password = SecretPassword, Url = "github.com", FolderId = Work, Tags = ["2fa", "dev"], Notes = "recovery codes" }).Id;
            Staging = d.Add(new VaultEntry { Title = "Staging", Username = "deploy", FolderId = Work, Tags = ["dev"] }).Id;
            Jira = d.Add(new VaultEntry { Title = "Jira", Username = "sh", FolderId = Dev, Tags = ["dev", "важно"] }).Id;
            Prod = d.Add(new VaultEntry { Title = "Prod", Username = "root", FolderId = Servers, Tags = ["2fa"] }).Id;
            Bank = d.Add(new VaultEntry { Title = "Bank", Username = "me", FolderId = Personal, Tags = ["2fa", "важно"] }).Id;
            Wiki = d.Add(new VaultEntry { Title = "Wiki", Username = "github-reader" }).Id;
        }
        App.Session.Open(Vault);
        Vm = App.Show<VaultViewModel>();
    }

    public FolderNodeViewModel Node(string id) => Vm.FindNode(id) ?? throw new KeyNotFoundException(id);

    public string[] ListTitles() => Vm.Entries.Select(e => e.Title).ToArray();

    public void Select(string folderId) => Vm.SelectedFolder = Node(folderId);

    public void SelectEntry(string entryId) => Vm.SelectedEntry = Vm.Entries.Single(e => e.Id == entryId);

    /// <summary>Открыть сохранённый файл заново тем же паролем — проверка, что правка дошла до диска.</summary>
    public async Task<Vault> ReopenFromDiskAsync()
    {
        var json = await App.Store.ReadVaultAsync(CancellationToken.None);
        Assert.NotNull(json);
        return Core.Vault.Open(json!, TestApp.GoodPassword);
    }

    public void Dispose() => App.Dispose();
}

public sealed class VaultViewModelTreeTests
{
    [Fact]
    public void Tree_ShowsRootFolders_WithRecursiveCounts_AndAllEntries()
    {
        using var s = new MainScreen();

        Assert.Equal(["Личное", "Работа"], s.Vm.Folders.Select(f => f.Name));
        Assert.Equal(6, s.Vm.AllEntriesCount);
        Assert.Equal(4, s.Node(s.Work).TotalEntryCount);   // 2 своих + Jira + Prod
        Assert.Equal(2, s.Node(s.Work).EntryCount);
        Assert.Equal(2, s.Node(s.Dev).TotalEntryCount);
        Assert.Equal(1, s.Node(s.Servers).TotalEntryCount);
        Assert.Same(s.Node(s.Work), s.Node(s.Dev).Parent);
        Assert.Equal(3, s.Node(s.Servers).Depth);
    }

    [Fact]
    public void AllEntries_IsSelectedInitially_AndListsWholeVault()
    {
        using var s = new MainScreen();

        Assert.True(s.Vm.IsAllEntriesSelected);
        Assert.Equal(Strings.AllEntries, s.Vm.ListTitle);
        Assert.Equal(["Bank", "GitHub", "Jira", "Prod", "Staging", "Wiki"], s.ListTitles());
    }

    [Fact]
    public void SelectingFolder_ListsItsEntries_TogetherWithSubfolders()
    {
        using var s = new MainScreen();

        s.Select(s.Work);
        Assert.Equal(["GitHub", "Jira", "Prod", "Staging"], s.ListTitles());
        Assert.Equal("Работа", s.Vm.ListTitle);
        Assert.False(s.Vm.IsAllEntriesSelected);
        Assert.All(s.Vm.Entries, e => Assert.False(e.ShowFolderPath));

        s.Select(s.Servers);
        Assert.Equal(["Prod"], s.ListTitles());

        s.Vm.SelectAllEntriesCommand.Execute(null);
        Assert.Equal(6, s.Vm.Entries.Count);
    }

    [Fact]
    public void EmptyFolder_ShowsEmptyList()
    {
        using var s = new MainScreen();
        var empty = s.Vault.Data.AddFolder("Пусто");
        s.Vm.Refresh();

        s.Select(empty.Id);

        Assert.Empty(s.Vm.Entries);
        Assert.True(s.Vm.IsListEmpty);
    }

    [Fact]
    public async Task ExpandedState_AndSelection_SurviveRebuild()
    {
        using var s = new MainScreen();
        s.Node(s.Work).IsExpanded = true;
        s.Select(s.Dev);

        s.Node(s.Personal).IsEditing = true;
        s.Node(s.Personal).EditName = "Дом";
        await s.Vm.CommitRenameCommand.ExecuteAsync(s.Node(s.Personal));

        Assert.True(s.Node(s.Work).IsExpanded);
        Assert.False(s.Node(s.Personal).IsExpanded);
        Assert.Same(s.Node(s.Dev), s.Vm.SelectedFolder);
        Assert.Equal(["Jira", "Prod"], s.ListTitles());
    }
}

public sealed class VaultViewModelTagTests
{
    [Fact]
    public void Tags_ShownByFrequency()
    {
        using var s = new MainScreen();

        Assert.True(s.Vm.HasTags);
        Assert.False(s.Vm.HasMoreTags);
        Assert.Equal(["2fa", "dev", "важно"], s.Vm.VisibleTags.Select(t => t.Tag));
        Assert.Equal([3, 3, 2], s.Vm.VisibleTags.Select(t => t.Count));
        Assert.Equal("#2fa", s.Vm.VisibleTags[0].Label);
    }

    [Fact]
    public void TagFilter_AppliesOnTopOfCurrentFolder()
    {
        using var s = new MainScreen();
        s.Select(s.Work);

        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "2fa"));

        Assert.Equal(["GitHub", "Prod"], s.ListTitles());   // Bank с тем же тегом — в другой папке
        Assert.True(s.Vm.VisibleTags.Single(t => t.Tag == "2fa").IsSelected);
        Assert.Equal(["2fa"], s.Vm.SelectedTags);
    }

    [Fact]
    public void SeveralTags_AreIntersected_AndToggleOffRestores()
    {
        using var s = new MainScreen();

        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "2fa"));
        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "важно"));
        Assert.Equal(["Bank"], s.ListTitles());

        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "2fa"));
        Assert.Equal(["Bank", "Jira"], s.ListTitles());

        s.Vm.ClearTagsCommand.Execute(null);
        Assert.Equal(6, s.Vm.Entries.Count);
        Assert.All(s.Vm.VisibleTags, t => Assert.False(t.IsSelected));
    }

    [Fact]
    public void TopTen_ThenMore_AndSelectedRareTagStaysVisible()
    {
        using var s = new MainScreen(seed: d =>
        {
            // t00 — у 12 записей, t01 — у 11, …, t11 — у одной.
            for (var i = 0; i < 12; i++)
                d.Add(new VaultEntry { Title = $"E{i:00}", Tags = Enumerable.Range(0, i + 1).Select(t => $"t{t:00}").ToList() });
        });

        Assert.True(s.Vm.HasMoreTags);
        Assert.Equal(VaultViewModel.TopTagCount, s.Vm.VisibleTags.Count);
        Assert.Equal("t00", s.Vm.VisibleTags[0].Tag);
        Assert.DoesNotContain(s.Vm.VisibleTags, t => t.Tag == "t11");
        Assert.Equal(Strings.TagsMore, s.Vm.MoreTagsLabel);

        s.Vm.ToggleMoreTagsCommand.Execute(null);
        Assert.Equal(12, s.Vm.VisibleTags.Count);
        Assert.Equal(Strings.TagsLess, s.Vm.MoreTagsLabel);

        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "t11"));
        s.Vm.ToggleMoreTagsCommand.Execute(null);

        Assert.Equal(11, s.Vm.VisibleTags.Count);   // топ-10 + выбранный редкий
        Assert.Contains(s.Vm.VisibleTags, t => t.Tag == "t11" && t.IsSelected);
        Assert.Equal(["E11"], s.ListTitles());
    }
}

public sealed class VaultViewModelSearchTests
{
    [Fact]
    public void Search_IsVaultWide_AndShowsFolderPathInGrey()
    {
        using var s = new MainScreen();
        s.Select(s.Personal);

        s.Vm.SearchQuery = "GITHUB";

        Assert.True(s.Vm.IsSearching);
        Assert.Equal(Strings.SearchResultsTitle, s.Vm.ListTitle);
        Assert.Equal(["GitHub", "Wiki"], s.ListTitles());   // Wiki — по логину github-reader
        var github = s.Vm.Entries.Single(e => e.Title == "GitHub");
        Assert.True(github.ShowFolderPath);
        Assert.Equal("Работа", github.FolderPath);
        Assert.False(s.Vm.Entries.Single(e => e.Title == "Wiki").ShowFolderPath);   // в корне пути нет
    }

    [Fact]
    public void SearchResults_ShowNestedPath()
    {
        using var s = new MainScreen();

        s.Vm.SearchQuery = "prod";

        var prod = Assert.Single(s.Vm.Entries);
        Assert.Equal("Работа › Разработка › Серверы", prod.FolderPath);
    }

    [Fact]
    public void Search_DoesNotMatchPasswordOrNotes()
    {
        using var s = new MainScreen();

        s.Vm.SearchQuery = "s3cr3t";
        Assert.Empty(s.Vm.Entries);

        s.Vm.SearchQuery = "recovery";
        Assert.Empty(s.Vm.Entries);
    }

    [Fact]
    public void Search_MatchesTags_AndTagFilterStillApplies()
    {
        using var s = new MainScreen();
        s.Vm.SearchQuery = "dev";
        Assert.Equal(["GitHub", "Jira", "Staging"], s.ListTitles());

        s.Vm.ToggleTagCommand.Execute(s.Vm.VisibleTags.Single(t => t.Tag == "2fa"));

        Assert.Equal(["GitHub"], s.ListTitles());
    }

    [Fact]
    public void ClearingSearch_ReturnsToFolder_AndSelectingFolderLeavesSearch()
    {
        using var s = new MainScreen();
        s.Select(s.Dev);
        s.Vm.SearchQuery = "bank";
        Assert.Equal(["Bank"], s.ListTitles());

        s.Vm.ClearSearchCommand.Execute(null);
        Assert.Equal(["Jira", "Prod"], s.ListTitles());

        s.Vm.SearchQuery = "bank";
        s.Select(s.Work);
        Assert.Equal("", s.Vm.SearchQuery);
        Assert.Equal(["GitHub", "Jira", "Prod", "Staging"], s.ListTitles());
    }
}

public sealed class VaultViewModelDetailsTests
{
    [Fact]
    public void SelectingEntry_ShowsDetails_WithMaskedPassword()
    {
        using var s = new MainScreen();
        Assert.Null(s.Vm.Details);

        s.SelectEntry(s.GitHub);

        var d = Assert.IsType<EntryDetailsViewModel>(s.Vm.Details);
        Assert.Equal("GitHub", d.Title);
        Assert.Equal("shuhrat", d.Username);
        Assert.Equal("github.com", d.Url);
        Assert.Equal(["#2fa", "#dev"], d.Tags);
        Assert.False(d.IsPasswordRevealed);
        Assert.Equal(EntryDetailsViewModel.PasswordMask, d.PasswordDisplay);
        Assert.True(d.PasswordDisplay != MainScreen.SecretPassword);

        d.TogglePasswordCommand.Execute(null);
        Assert.True(d.PasswordDisplay == MainScreen.SecretPassword);
        d.TogglePasswordCommand.Execute(null);
        Assert.Equal(EntryDetailsViewModel.PasswordMask, d.PasswordDisplay);
    }

    [Fact]
    public void ChangingSelection_HidesPasswordAgain()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        s.Vm.Details!.IsPasswordRevealed = true;

        s.SelectEntry(s.Bank);
        s.SelectEntry(s.GitHub);

        Assert.False(s.Vm.Details!.IsPasswordRevealed);
    }

    [Fact]
    public void Details_FolderPath_IsClickable_AndOpensFolderInTree()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Prod);
        var path = s.Vm.Details!.Path;
        Assert.Equal(["Работа", "Разработка", "Серверы"], path.Select(p => p.Name));
        Assert.True(path[^1].IsLast);
        Assert.False(path[0].IsLast);

        s.Vm.OpenFolderCommand.Execute(path[1].FolderId);

        Assert.Same(s.Node(s.Dev), s.Vm.SelectedFolder);
        Assert.True(s.Node(s.Work).IsExpanded);
        Assert.Equal(["Jira", "Prod"], s.ListTitles());
        Assert.Equal(s.Prod, s.Vm.SelectedEntry?.Id);   // запись остаётся выбранной
    }

    [Fact]
    public void OpenFolder_FromSearch_LeavesSearch()
    {
        using var s = new MainScreen();
        s.Vm.SearchQuery = "bank";
        s.SelectEntry(s.Bank);

        s.Vm.OpenFolderCommand.Execute(s.Personal);

        Assert.False(s.Vm.IsSearching);
        Assert.Same(s.Node(s.Personal), s.Vm.SelectedFolder);
        Assert.Equal(["Bank"], s.ListTitles());
    }

    [Fact]
    public void RootEntry_HasNoPath()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Wiki);
        Assert.False(s.Vm.Details!.HasPath);
    }

    [Fact]
    public void SelectedEntryHiddenByFilter_ClearsDetails()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Wiki);

        s.Select(s.Work);

        Assert.Null(s.Vm.SelectedEntry);
        Assert.Null(s.Vm.Details);
    }

    [Fact]
    public async Task Copy_GoesThroughSecureClipboard_WithClearTimeout()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);
        await s.Vm.CopyUsernameCommand.ExecuteAsync(null);
        await s.Vm.CopyUrlCommand.ExecuteAsync(null);

        Assert.Equal(3, s.Clipboard.Calls.Count);
        Assert.True(s.Clipboard.Calls[0].Text == MainScreen.SecretPassword);
        Assert.Equal("shuhrat", s.Clipboard.Calls[1].Text);
        Assert.Equal("github.com", s.Clipboard.Calls[2].Text);
        Assert.All(s.Clipboard.Calls, c => Assert.Equal(TimeSpan.FromSeconds(30), c.ClearAfter));
    }

    [Fact]
    public async Task Copy_ShowsToastWithCountdown_FromSettingsTimeout()
    {
        using var s = new MainScreen();
        await s.App.Get<ISettingsService>().SaveAsync(new AppSettings { ClipboardClearSeconds = 45 });
        s.SelectEntry(s.GitHub);

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);

        Assert.Equal(TimeSpan.FromSeconds(45), s.Clipboard.Calls.Single().ClearAfter);
        Assert.Same(s.App.Get<ToastViewModel>(), s.Vm.Toast);
        Assert.True(s.Vm.Toast.IsVisible);
        Assert.True(s.Vm.Toast.HasCountdown);
        Assert.Equal(Strings.ToastCopiedPassword, s.Vm.Toast.Message);

        await s.Vm.CopyUsernameCommand.ExecuteAsync(null);
        Assert.Equal(Strings.ToastCopiedLogin, s.Vm.Toast.Message);
    }

    [Fact]
    public async Task Copy_ClipboardFailure_ShowsErrorToast()
    {
        using var s = new MainScreen();
        s.Clipboard.Fail = true;
        s.SelectEntry(s.GitHub);

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);

        Assert.True(s.Vm.Toast.IsVisible);
        Assert.False(s.Vm.Toast.HasCountdown);
        Assert.Equal(Strings.ToastCopyFailed, s.Vm.Toast.Message);
        Assert.Null(s.Vm.ErrorMessage);
    }

    [Fact]
    public async Task Copy_EmptyField_DoesNothing()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Staging);   // без пароля и URL

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);

        Assert.Empty(s.Clipboard.Calls);
    }

    [Fact]
    public async Task Copy_MultiSelection_CopiesPrimaryEntry()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);
        // Мультивыбор: Details не создаётся, но копирование работает по SelectedEntry.
        s.Vm.UpdateSelection(
        [
            s.Vm.Entries.Single(e => e.Id == s.GitHub),
            s.Vm.Entries.Single(e => e.Id == s.Bank),
        ]);
        Assert.True(s.Vm.HasMultiSelection);
        Assert.Null(s.Vm.Details);

        await s.Vm.CopyPasswordCommand.ExecuteAsync(null);

        Assert.Equal(MainScreen.SecretPassword, Assert.Single(s.Clipboard.Calls).Text);
    }

    [Fact]
    public void CanExecute_EntryCommands_RequireSelection()
    {
        using var s = new MainScreen();

        Assert.False(s.Vm.EditEntryCommand.CanExecute(null));
        Assert.False(s.Vm.RequestDeleteEntryCommand.CanExecute(null));
        Assert.False(s.Vm.CopyPasswordCommand.CanExecute(null));
        Assert.False(s.Vm.CopyUsernameCommand.CanExecute(null));
        Assert.False(s.Vm.OpenUrlCommand.CanExecute(null));
        Assert.False(s.Vm.RequestMoveEntryCommand.CanExecute(null));

        s.SelectEntry(s.GitHub);
        Assert.True(s.Vm.EditEntryCommand.CanExecute(null));
        Assert.True(s.Vm.RequestDeleteEntryCommand.CanExecute(null));
        Assert.True(s.Vm.CopyPasswordCommand.CanExecute(null));
        Assert.True(s.Vm.CopyUsernameCommand.CanExecute(null));
        Assert.True(s.Vm.OpenUrlCommand.CanExecute(null));
        Assert.True(s.Vm.RequestMoveEntryCommand.CanExecute(null));

        s.SelectEntry(s.Staging);   // без пароля и URL
        Assert.False(s.Vm.CopyPasswordCommand.CanExecute(null));
        Assert.False(s.Vm.OpenUrlCommand.CanExecute(null));
        Assert.True(s.Vm.CopyUsernameCommand.CanExecute(null));
    }

    [Fact]
    public void ExitCommand_Exists_ForMenu()
    {
        using var s = new MainScreen();
        Assert.True(s.Vm.ExitCommand is not null);
    }

    [Fact]
    public void Lock_ClearsScreen_AndReturnsToUnlock()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.GitHub);

        s.Vm.LockCommand.Execute(null);

        Assert.True(s.Vault.IsLocked);
        Assert.IsType<UnlockViewModel>(s.App.Navigation.Current);
        Assert.Null(s.Vm.Details);
        Assert.Empty(s.Vm.Entries);
        Assert.Empty(s.Vm.Folders);
    }
}

public sealed class VaultViewModelFolderTests
{
    [Fact]
    public async Task NewRootFolder_IsCreated_Saved_AndOpenedForRename()
    {
        using var s = new MainScreen();
        var saved = 0;
        s.App.Session.Saved += (_, _) => saved++;

        await s.Vm.NewFolderCommand.ExecuteAsync(null);

        var node = Assert.Single(s.Vm.Folders, f => f.Name == Strings.NewFolderName);
        Assert.True(node.IsEditing);
        Assert.Same(node, s.Vm.SelectedFolder);
        Assert.Equal(1, saved);
        Assert.True((await s.App.Store.ReadStateAsync(CancellationToken.None)).Dirty);
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Contains(reopened.Data.Folders, f => f.Name == Strings.NewFolderName && f.ParentId == "");

        node.EditName = "Хобби";
        await s.Vm.CommitRenameCommand.ExecuteAsync(node);
        Assert.Contains(s.Vm.Folders, f => f.Name == "Хобби" && !f.IsEditing);
        Assert.Equal(2, saved);
    }

    [Fact]
    public async Task NewFolder_GetsUniqueName()
    {
        using var s = new MainScreen();
        await s.Vm.NewFolderCommand.ExecuteAsync(null);
        await s.Vm.NewFolderCommand.ExecuteAsync(null);

        Assert.Contains(s.Vm.Folders, f => f.Name == Strings.NewFolderName + " 2");
        Assert.Single(s.Vm.Folders, f => f.IsEditing);
    }

    [Fact]
    public async Task NewSubfolder_FromContextMenu_ExpandsParent()
    {
        using var s = new MainScreen();

        await s.Vm.NewFolderCommand.ExecuteAsync(s.Node(s.Personal));

        var parent = s.Node(s.Personal);
        Assert.True(parent.IsExpanded);
        var child = Assert.Single(parent.Children);
        Assert.True(child.IsEditing);
        Assert.Equal(2, child.Depth);
        Assert.Contains(s.Vault.Data.Folders, f => f.ParentId == s.Personal);
    }

    [Fact]
    public async Task NewFolder_BeyondMaxDepth_ShowsMessage()
    {
        using var s = new MainScreen(seed: d =>
        {
            string? parent = null;
            for (var i = 1; i <= FolderResolver.MaxDepth; i++) parent = d.AddFolder($"L{i}", parent).Id;
        });
        var deepest = s.Vm.Folders[0].SelfAndDescendantsForTest().Single(n => n.Depth == FolderResolver.MaxDepth);
        var before = s.Vault.Data.Folders.Count;

        await s.Vm.NewFolderCommand.ExecuteAsync(deepest);

        Assert.Equal(string.Format(Strings.ErrorFolderTooDeep, 8), s.Vm.ErrorMessage);
        Assert.Contains("8", s.Vm.ErrorMessage);
        Assert.Equal(before, s.Vault.Data.Folders.Count);
        Assert.Null(await s.App.Store.ReadVaultAsync(CancellationToken.None));   // ничего не сохранялось
    }

    [Fact]
    public void BeginRename_WithoutArgument_UsesSelectedFolder_AsF2()
    {
        using var s = new MainScreen();
        s.Select(s.Dev);

        s.Vm.BeginRenameCommand.Execute(null);

        Assert.True(s.Node(s.Dev).IsEditing);
        Assert.Equal("Разработка", s.Node(s.Dev).EditName);
    }

    [Fact]
    public void OnlyOneFolderIsEditedAtATime()
    {
        using var s = new MainScreen();
        s.Vm.BeginRenameCommand.Execute(s.Node(s.Dev));
        s.Vm.BeginRenameCommand.Execute(s.Node(s.Personal));

        Assert.False(s.Node(s.Dev).IsEditing);
        Assert.True(s.Node(s.Personal).IsEditing);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("a/b")]
    public async Task Rename_InvalidName_ShowsMessage_AndKeepsEditing(string name)
    {
        using var s = new MainScreen();
        var node = s.Node(s.Dev);
        s.Vm.BeginRenameCommand.Execute(node);
        node.EditName = name;

        await s.Vm.CommitRenameCommand.ExecuteAsync(node);

        Assert.Equal(string.Format(Strings.ErrorFolderName, VaultFolder.MaxNameLength), s.Vm.ErrorMessage);
        Assert.True(node.IsEditing);
        Assert.Equal("Разработка", s.Vault.Data.FindFolder(s.Dev)!.Name);
    }

    [Fact]
    public async Task Rename_TooLong_ShowsMessage()
    {
        using var s = new MainScreen();
        var node = s.Node(s.Dev);
        s.Vm.BeginRenameCommand.Execute(node);
        node.EditName = new string('x', VaultFolder.MaxNameLength + 1);

        await s.Vm.CommitRenameCommand.ExecuteAsync(node);

        Assert.NotNull(s.Vm.ErrorMessage);
        Assert.Contains("64", s.Vm.ErrorMessage);
    }

    [Fact]
    public async Task Rename_Cancel_RestoresName_AndUnchangedNameDoesNotSave()
    {
        using var s = new MainScreen();
        var node = s.Node(s.Dev);
        s.Vm.BeginRenameCommand.Execute(node);
        node.EditName = "Другое";
        s.Vm.CancelRenameCommand.Execute(node);
        Assert.False(node.IsEditing);
        Assert.Equal("Разработка", node.EditName);

        s.Vm.BeginRenameCommand.Execute(node);
        await s.Vm.CommitRenameCommand.ExecuteAsync(node);   // имя не менялось

        Assert.False(node.IsEditing);
        Assert.Null(await s.App.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Rename_Saves_AndUpdatesDetailsPath()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Jira);
        var node = s.Node(s.Dev);
        s.Vm.BeginRenameCommand.Execute(node);
        node.EditName = "  Dev  ";

        await s.Vm.CommitRenameCommand.ExecuteAsync(node);

        Assert.Null(s.Vm.ErrorMessage);
        Assert.Equal("Dev", s.Node(s.Dev).Name);
        Assert.Equal(["Работа", "Dev"], s.Vm.Details!.Path.Select(p => p.Name));
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Equal("Dev", reopened.Data.FindFolder(s.Dev)!.Name);
    }

    [Fact]
    public void DeleteRequest_ShowsConfirmation_WithCountsAndTarget()
    {
        using var s = new MainScreen();

        s.Vm.RequestDeleteFolderCommand.Execute(s.Node(s.Dev));

        var pending = Assert.IsType<ConfirmDeleteFolderViewModel>(s.Vm.PendingDelete);
        Assert.Equal(s.Dev, pending.FolderId);
        Assert.Equal("Удалить папку «Разработка»? 1 запись и 1 подпапка переместятся в «Работа».", pending.Message);
        Assert.NotNull(s.Vault.Data.FindFolder(s.Dev));   // до подтверждения ничего не удалено
    }

    [Fact]
    public async Task DeleteCancel_KeepsFolder()
    {
        using var s = new MainScreen();
        s.Vm.RequestDeleteFolderCommand.Execute(s.Node(s.Dev));

        s.Vm.CancelDeleteCommand.Execute(null);

        Assert.Null(s.Vm.PendingDelete);
        Assert.NotNull(s.Vault.Data.FindFolder(s.Dev));
        Assert.Null(await s.App.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task DeleteConfirm_MovesContentToParent_NeverDeletesEntries()
    {
        using var s = new MainScreen();
        s.Select(s.Dev);
        s.Vm.RequestDeleteFolderCommand.Execute(null);   // выбранная папка

        await s.Vm.ConfirmDeleteCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.PendingDelete);
        Assert.Null(s.Vault.Data.FindFolder(s.Dev));
        Assert.Equal(6, s.Vm.AllEntriesCount);
        Assert.Same(s.Node(s.Work), s.Vm.SelectedFolder);   // выбор переходит к родителю
        Assert.Equal(["Серверы"], s.Node(s.Work).Children.Select(c => c.Name));
        Assert.Equal(4, s.Node(s.Work).TotalEntryCount);
        Assert.Equal(3, s.Node(s.Work).EntryCount);            // Jira теперь прямо в «Работа»
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Equal(6, reopened.Data.Entries.Count);
        Assert.Null(reopened.Data.FindFolder(s.Dev));
    }

    [Fact]
    public async Task SaveFailure_ShowsMessage_EditStaysInMemory()
    {
        using var s = new MainScreen(configure: services =>
            services.AddSingleton<IVaultSession>(new VaultSession(new SyncEngine(new FakeRemoteStorage(), new FailingStore()))));
        // Сессия подменена — открыть хранилище в ней и показать экран заново.
        s.App.Session.Open(s.Vault);
        var vm = s.App.Show<VaultViewModel>();

        await vm.NewFolderCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorSaveFailed, vm.ErrorMessage);
        Assert.Contains(s.Vault.Data.Folders, f => f.Name == Strings.NewFolderName);
    }
}

public sealed class DeleteConfirmationTextTests
{
    private static FolderNodeViewModel Node(int entries, int subfolders, bool atRoot)
    {
        using var s = new MainScreen(seed: _ => { });
        var d = s.Vault.Data;
        var parent = atRoot ? null : d.AddFolder("Работа").Id;
        var x = d.AddFolder("X", parent).Id;
        for (var i = 0; i < entries; i++) d.Add(new VaultEntry { Title = $"e{i}", FolderId = x });
        for (var i = 0; i < subfolders; i++) d.AddFolder($"sub{i}", x);
        s.Vm.Refresh();
        return s.Vm.FindNode(x)!;
    }

    [Theory]
    [InlineData(12, 2, false, "Удалить папку «X»? 12 записей и 2 подпапки переместятся в «Работа».")]
    [InlineData(1, 0, false, "Удалить папку «X»? 1 запись переместится в «Работа».")]
    [InlineData(21, 0, false, "Удалить папку «X»? 21 запись переместится в «Работа».")]
    [InlineData(3, 0, false, "Удалить папку «X»? 3 записи переместятся в «Работа».")]
    [InlineData(11, 0, false, "Удалить папку «X»? 11 записей переместятся в «Работа».")]
    [InlineData(0, 1, false, "Удалить папку «X»? 1 подпапка переместится в «Работа».")]
    [InlineData(0, 5, false, "Удалить папку «X»? 5 подпапок переместятся в «Работа».")]
    [InlineData(2, 1, true, "Удалить папку «X»? 2 записи и 1 подпапка переместятся в корень хранилища.")]
    [InlineData(1, 0, true, "Удалить папку «X»? 1 запись переместится в корень хранилища.")]
    [InlineData(0, 0, true, "Удалить папку «X»? Папка пуста.")]
    public void Text(int entries, int subfolders, bool atRoot, string expected) =>
        Assert.Equal(expected, VaultViewModel.DeleteConfirmationText(Node(entries, subfolders, atRoot)));

    [Theory]
    [InlineData(0, RussianPlural.Form.Many)]
    [InlineData(1, RussianPlural.Form.One)]
    [InlineData(2, RussianPlural.Form.Few)]
    [InlineData(4, RussianPlural.Form.Few)]
    [InlineData(5, RussianPlural.Form.Many)]
    [InlineData(11, RussianPlural.Form.Many)]
    [InlineData(12, RussianPlural.Form.Many)]
    [InlineData(14, RussianPlural.Form.Many)]
    [InlineData(21, RussianPlural.Form.One)]
    [InlineData(22, RussianPlural.Form.Few)]
    [InlineData(111, RussianPlural.Form.Many)]
    [InlineData(101, RussianPlural.Form.One)]
    public void PluralForms(int n, RussianPlural.Form expected) => Assert.Equal(expected, RussianPlural.Of(n));
}

public sealed class VaultViewModelMoveTests
{
    [Fact]
    public void CanDrop_Folder_RejectsSelfDescendantsAndCurrentParent()
    {
        using var s = new MainScreen();
        var work = new DragPayload(DragKind.Folder, s.Work);

        Assert.False(s.Vm.CanDrop(work, s.Work));
        Assert.False(s.Vm.CanDrop(work, s.Dev));
        Assert.False(s.Vm.CanDrop(work, s.Servers));
        Assert.False(s.Vm.CanDrop(work, null));        // уже в корне
        Assert.True(s.Vm.CanDrop(work, s.Personal));

        var dev = new DragPayload(DragKind.Folder, s.Dev);
        Assert.True(s.Vm.CanDrop(dev, null));
        Assert.False(s.Vm.CanDrop(dev, s.Work));
    }

    [Fact]
    public void CanDrop_Folder_RespectsMaxDepth()
    {
        using var s = new MainScreen();
        string parent = s.Personal;
        for (var i = 2; i <= 6; i++) parent = s.Vault.Data.AddFolder($"L{i}", parent).Id;   // Личное › L2…L6 (глубина 6)
        s.Vm.Refresh();
        var work = new DragPayload(DragKind.Folder, s.Work);   // высота поддерева 3

        Assert.False(s.Vm.CanDrop(work, parent));             // 6 + 3 > 8
        var l5 = s.Node(parent).Parent!.Id;
        Assert.True(s.Vm.CanDrop(work, s.Node(l5).Parent!.Id)); // 4 + 3 ≤ 8
    }

    [Fact]
    public void CanDrop_Entry_RejectsCurrentFolder()
    {
        using var s = new MainScreen();
        var jira = new DragPayload(DragKind.Entry, s.Jira);

        Assert.False(s.Vm.CanDrop(jira, s.Dev));
        Assert.True(s.Vm.CanDrop(jira, s.Work));
        Assert.True(s.Vm.CanDrop(jira, null));
        Assert.False(s.Vm.CanDrop(new DragPayload(DragKind.Entry, s.Wiki), null));
        Assert.False(s.Vm.CanDrop(new DragPayload(DragKind.Entry, "missing"), null));
    }

    [Fact]
    public async Task DropEntry_OnFolder_MovesAndSaves()
    {
        using var s = new MainScreen();
        s.Select(s.Personal);

        Assert.True(await s.Vm.DropAsync(new DragPayload(DragKind.Entry, s.Wiki), s.Personal));

        Assert.Equal(["Bank", "Wiki"], s.ListTitles());
        Assert.Equal(2, s.Node(s.Personal).TotalEntryCount);
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Equal(s.Personal, reopened.Data.Find(s.Wiki)!.FolderId);
    }

    [Fact]
    public async Task DropEntry_OnAllEntries_MovesToRoot()
    {
        using var s = new MainScreen();

        Assert.True(await s.Vm.DropAsync(new DragPayload(DragKind.Entry, s.Prod), null));

        Assert.Equal("", s.Vault.Data.Find(s.Prod)!.FolderId);
        Assert.Equal(0, s.Node(s.Servers).TotalEntryCount);
    }

    [Fact]
    public async Task DropFolder_OnFolder_MovesSubtree_AndExpandsTarget()
    {
        using var s = new MainScreen();

        Assert.True(await s.Vm.DropAsync(new DragPayload(DragKind.Folder, s.Dev), s.Personal));

        Assert.Same(s.Node(s.Personal), s.Node(s.Dev).Parent);
        Assert.True(s.Node(s.Personal).IsExpanded);
        Assert.Equal(3, s.Node(s.Personal).TotalEntryCount);
        Assert.Equal(2, s.Node(s.Work).TotalEntryCount);
        using var reopened = await s.ReopenFromDiskAsync();
        Assert.Equal(s.Personal, reopened.Data.FindFolder(s.Dev)!.ParentId);
    }

    [Fact]
    public async Task DropFolder_IntoDescendant_ShowsMessage()
    {
        using var s = new MainScreen();

        Assert.False(await s.Vm.DropAsync(new DragPayload(DragKind.Folder, s.Work), s.Servers));

        Assert.Equal(Strings.ErrorMoveIntoDescendant, s.Vm.ErrorMessage);
        Assert.Equal("", s.Vault.Data.FindFolder(s.Work)!.ParentId);
    }

    [Fact]
    public async Task DropFolder_TooDeep_ShowsDepthMessage()
    {
        using var s = new MainScreen();
        string parent = s.Personal;
        for (var i = 2; i <= 6; i++) parent = s.Vault.Data.AddFolder($"L{i}", parent).Id;
        s.Vm.Refresh();

        Assert.False(await s.Vm.DropAsync(new DragPayload(DragKind.Folder, s.Work), parent));

        Assert.Equal(string.Format(Strings.ErrorFolderTooDeep, FolderResolver.MaxDepth), s.Vm.ErrorMessage);
    }

    [Fact]
    public async Task Drop_OnSamePlace_IsNoOp()
    {
        using var s = new MainScreen();

        Assert.False(await s.Vm.DropAsync(new DragPayload(DragKind.Entry, s.Jira), s.Dev));
        Assert.False(await s.Vm.DropAsync(new DragPayload(DragKind.Folder, s.Dev), s.Work));

        Assert.Null(s.Vm.ErrorMessage);
        Assert.Null(await s.App.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Drop_OnFolderDeletedMeanwhile_ShowsNotFound()
    {
        using var s = new MainScreen();
        s.Vault.Data.DeleteFolder(s.Personal);   // например, пришло синком

        Assert.False(await s.Vm.DropAsync(new DragPayload(DragKind.Entry, s.Wiki), s.Personal));

        Assert.Equal(Strings.ErrorFolderNotFound, s.Vm.ErrorMessage);
        Assert.Null(s.Vm.FindNode(s.Personal));   // экран перестроен
    }

    [Fact]
    public void MoveToDialog_ForFolder_ListsTree_AndDisablesInvalidTargets()
    {
        using var s = new MainScreen();

        s.Vm.RequestMoveFolderCommand.Execute(s.Node(s.Dev));

        var dialog = Assert.IsType<MoveToDialogViewModel>(s.Vm.MoveDialog);
        Assert.Equal(string.Format(Strings.MoveFolderTitle, "Разработка"), dialog.Title);
        Assert.Equal(["", s.Personal, s.Work, s.Dev, s.Servers], dialog.Targets.Select(t => t.FolderId));
        Assert.Equal([0, 1, 1, 2, 3], dialog.Targets.Select(t => t.Depth));
        Assert.Equal([true, true, false, false, false], dialog.Targets.Select(t => t.IsEnabled));
        Assert.Equal(Strings.RootFolderName, dialog.Targets[0].Name);

        dialog.Selected = dialog.Targets[2];
        Assert.False(dialog.CanConfirm);
        dialog.Selected = dialog.Targets[1];
        Assert.True(dialog.CanConfirm);
    }

    [Fact]
    public async Task MoveToDialog_Confirm_MovesFolder()
    {
        using var s = new MainScreen();
        s.Vm.RequestMoveFolderCommand.Execute(s.Node(s.Servers));
        s.Vm.MoveDialog!.Selected = s.Vm.MoveDialog.Targets.Single(t => t.FolderId == "");

        await s.Vm.ConfirmMoveCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.MoveDialog);
        Assert.Contains(s.Vm.Folders, f => f.Id == s.Servers);
        Assert.Equal("", s.Vault.Data.FindFolder(s.Servers)!.ParentId);
    }

    [Fact]
    public async Task MoveToDialog_ForSelectedEntry_MovesEntry()
    {
        using var s = new MainScreen();
        s.SelectEntry(s.Bank);

        s.Vm.RequestMoveEntryCommand.Execute(null);
        var dialog = s.Vm.MoveDialog!;
        Assert.Equal(string.Format(Strings.MoveEntryTitle, "Bank"), dialog.Title);
        Assert.False(dialog.Targets.Single(t => t.FolderId == s.Personal).IsEnabled);
        dialog.Selected = dialog.Targets.Single(t => t.FolderId == s.Servers);
        await s.Vm.ConfirmMoveCommand.ExecuteAsync(null);

        Assert.Equal(s.Servers, s.Vault.Data.Find(s.Bank)!.FolderId);
        Assert.Equal(["Работа", "Разработка", "Серверы"], s.Vm.Details!.Path.Select(p => p.Name));
    }

    [Fact]
    public async Task MoveToDialog_Cancel_DoesNothing()
    {
        using var s = new MainScreen();
        s.Vm.RequestMoveFolderCommand.Execute(s.Node(s.Dev));
        s.Vm.MoveDialog!.Selected = s.Vm.MoveDialog.Targets[1];

        s.Vm.CancelMoveCommand.Execute(null);
        await s.Vm.ConfirmMoveCommand.ExecuteAsync(null);

        Assert.Null(s.Vm.MoveDialog);
        Assert.Equal(s.Work, s.Vault.Data.FindFolder(s.Dev)!.ParentId);
    }

    [Theory]
    [InlineData("folder:abc", DragKind.Folder, "abc")]
    [InlineData("entry:xyz", DragKind.Entry, "xyz")]
    public void DragPayload_RoundTrips(string text, DragKind kind, string id)
    {
        var p = DragPayload.TryDecode(text);
        Assert.Equal(new DragPayload(kind, id), p);
        Assert.Equal(text, p!.Encode());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("folder:")]
    [InlineData("https://example.com")]
    public void DragPayload_RejectsForeignData(string? text) => Assert.Null(DragPayload.TryDecode(text));
}

internal static class FolderNodeTestExtensions
{
    public static IEnumerable<FolderNodeViewModel> SelfAndDescendantsForTest(this FolderNodeViewModel node)
    {
        yield return node;
        foreach (var c in node.Children)
            foreach (var d in c.SelfAndDescendantsForTest()) yield return d;
    }
}

/// <summary>Открытие URL выбранной записи (↗ / Ctrl+U): только через <see cref="IUrlLauncher"/>.</summary>
public sealed class VaultViewModelOpenUrlTests
{
    private sealed class RecordingUrlLauncher(bool result) : IUrlLauncher
    {
        public List<string> Opened { get; } = [];
        public Task<bool> OpenAsync(string url) { Opened.Add(url); return Task.FromResult(result); }
    }

    [Fact]
    public async Task OpenUrl_OpensSelectedEntryUrl()
    {
        var launcher = new RecordingUrlLauncher(result: true);
        using var s = new MainScreen(
            c => c.AddSingleton<IUrlLauncher>(launcher),
            d => d.Add(new VaultEntry { Title = "Site", Username = "u", Password = "p", Url = "https://example.com" }));

        s.Vm.SelectedEntry = s.Vm.Entries.Single(e => e.Title == "Site");
        await s.Vm.OpenUrlCommand.ExecuteAsync(null);

        Assert.Equal(["https://example.com"], launcher.Opened);
        Assert.Null(s.Vm.ErrorMessage);
    }

    [Fact]
    public async Task OpenUrl_Failure_ShowsError()
    {
        var launcher = new RecordingUrlLauncher(result: false);
        using var s = new MainScreen(
            c => c.AddSingleton<IUrlLauncher>(launcher),
            d => d.Add(new VaultEntry { Title = "Site", Username = "u", Password = "p", Url = "https://example.com" }));

        s.Vm.SelectedEntry = s.Vm.Entries.Single(e => e.Title == "Site");
        await s.Vm.OpenUrlCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorOpenUrlFailed, s.Vm.ErrorMessage);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("file:///etc/passwd")]
    [InlineData("not a url")]
    [InlineData("")]
    [InlineData("ftp://example.com")]
    [InlineData("mailto:me@example.com")]
    [InlineData("ms-settings:")]
    [InlineData("data:text/html,x")]
    [InlineData("//evil.com")]
    [InlineData("my bank")]
    [InlineData("bank")]
    [InlineData("https://")]
    public async Task ShellUrlLauncher_RejectsNonHttpUrls(string url)
    {
        Assert.Null(ShellUrlLauncher.Normalize(url));
        Assert.False(await new ShellUrlLauncher().OpenAsync(url));
    }

    [Theory]
    [InlineData("github.com", "https://github.com/")]
    [InlineData("  github.com/login ", "https://github.com/login")]
    [InlineData("http://intranet.local", "http://intranet.local/")]
    [InlineData("HTTPS://Example.com/a?b=1", "https://example.com/a?b=1")]
    [InlineData("localhost:8080", "https://localhost:8080/")]
    [InlineData("mail.local:8443/x", "https://mail.local:8443/x")]
    public void ShellUrlLauncher_Normalize_AddsHttpsToBareHost(string url, string expected)
    {
        Assert.Equal(expected, ShellUrlLauncher.Normalize(url)?.AbsoluteUri);
    }
}

/// <summary>Сортировка таблицы записей кликом по заголовку (UI.md §2).</summary>
public sealed class VaultViewModelSortTests
{
    [Fact]
    public void SortByColumn_OrdersAndTogglesDirection()
    {
        using var s = new MainScreen();

        s.Vm.SortByCommand.Execute(EntrySortColumn.Username);
        Assert.False(s.Vm.SortDescending);
        Assert.Equal(["Staging", "Wiki", "Bank", "Prod", "Jira", "GitHub"], s.ListTitles());

        s.Vm.SortByCommand.Execute(EntrySortColumn.Username);
        Assert.True(s.Vm.SortDescending);
        Assert.Equal(["GitHub", "Jira", "Prod", "Bank", "Wiki", "Staging"], s.ListTitles());
    }

    [Fact]
    public void SortByOtherColumn_StartsAscending_AndHeaderShowsMark()
    {
        using var s = new MainScreen();

        s.Vm.SortByCommand.Execute(EntrySortColumn.Url);
        Assert.False(s.Vm.SortDescending);
        Assert.Equal(Strings.ColumnTitle, s.Vm.TitleHeader);
        Assert.Equal(Strings.ColumnUrl + " ▲", s.Vm.UrlHeader);

        s.Vm.SortByCommand.Execute(EntrySortColumn.Title);
        Assert.Equal(Strings.ColumnTitle + " ▲", s.Vm.TitleHeader);
    }
}
