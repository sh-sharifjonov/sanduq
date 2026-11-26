using Sanduq.Core.Model;
using Sanduq.Core.Sync;

namespace Sanduq.Core.Tests;

/// <summary>Операции с папками и тегами в VaultData, слияние папок (VAULT_FORMAT.md §4.1, §5.2).</summary>
public class FolderTests
{
    private static VaultFolder F(string id, long updated, string name = "f", string parent = "", bool deleted = false) =>
        new() { Id = id, Name = name, ParentId = parent, CreatedAt = 1, UpdatedAt = updated, Deleted = deleted };

    // ---- создание / переименование / перенос ----

    [Fact]
    public void AddFolder_SetsIdTimestampsAndTrimsName()
    {
        var data = new VaultData(new FakeClock(100));
        var work = data.AddFolder("  Работа ");
        var dev = data.AddFolder("Разработка", work.Id.ToUpperInvariant());

        Assert.Equal("Работа", work.Name);
        Assert.Equal("", work.ParentId);
        Assert.Equal(work.Id, dev.ParentId);
        Assert.Equal(work.Id, work.Id.ToLowerInvariant());
        Assert.Equal((100L, 100L), (work.CreatedAt, work.UpdatedAt));
        Assert.True(Guid.TryParse(work.Id, out _));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("a/b")]
    public void AddFolder_RejectsInvalidName(string name)
    {
        var data = new VaultData();
        Assert.Throws<ArgumentException>(() => data.AddFolder(name));
    }

    [Fact]
    public void FolderName_LengthLimit()
    {
        var data = new VaultData();
        data.AddFolder(new string('x', 64));
        Assert.Throws<ArgumentException>(() => data.AddFolder(new string('x', 65)));
    }

    [Fact]
    public void AddFolder_UnknownOrDeletedParent_Throws()
    {
        var data = new VaultData();
        Assert.Throws<KeyNotFoundException>(() => data.AddFolder("x", "nope"));
        var gone = data.AddFolder("gone");
        data.DeleteFolder(gone.Id);
        Assert.Throws<KeyNotFoundException>(() => data.AddFolder("x", gone.Id));
    }

    [Fact]
    public void AddFolder_DeeperThanMaxDepth_Throws()
    {
        var data = new VaultData();
        string? parent = null;
        for (var i = 0; i < FolderResolver.MaxDepth; i++) parent = data.AddFolder($"l{i + 1}", parent).Id;
        Assert.Throws<InvalidOperationException>(() => data.AddFolder("l9", parent));
    }

    [Fact]
    public void RenameFolder_BumpsUpdatedAtMonotonically()
    {
        var clock = new FakeClock(1_000);
        var data = new VaultData(clock);
        var f = data.AddFolder("a");
        clock.NowMs = 500;
        var r = data.RenameFolder(f.Id, "b");
        Assert.Equal("b", r.Name);
        Assert.Equal(1_001, r.UpdatedAt);
        Assert.Equal(f.CreatedAt, r.CreatedAt);
    }

    [Fact]
    public void MoveFolder_IntoSelfOrDescendant_Throws()
    {
        var data = new VaultData();
        var a = data.AddFolder("a");
        var b = data.AddFolder("b", a.Id);
        var c = data.AddFolder("c", b.Id);
        Assert.Throws<InvalidOperationException>(() => data.MoveFolder(a.Id, a.Id));
        Assert.Throws<InvalidOperationException>(() => data.MoveFolder(a.Id, c.Id));

        var moved = data.MoveFolder(c.Id, null);
        Assert.Equal("", moved.ParentId);
        Assert.Equal(c.Id, data.MoveFolder(c.Id, a.Id).Id);
    }

    [Fact]
    public void MoveFolder_SubtreeWouldExceedMaxDepth_Throws()
    {
        var data = new VaultData();
        string? deep = null;
        for (var i = 0; i < 6; i++) deep = data.AddFolder($"l{i + 1}", deep).Id;   // уровень 6
        var x = data.AddFolder("x");
        var y = data.AddFolder("y", x.Id);
        data.AddFolder("z", y.Id);                                                // поддерево высотой 3
        Assert.Throws<InvalidOperationException>(() => data.MoveFolder(x.Id, deep));   // 6 + 3 > 8
        data.MoveFolder(y.Id, deep);                                                    // 6 + 2 = 8 — можно
    }

    // ---- удаление папки ----

    [Fact]
    public void DeleteFolder_IsTombstoneKeepingParent_AndContentMovesToAncestor()
    {
        var data = new VaultData(new FakeClock(10));
        var work = data.AddFolder("Работа");
        var dev = data.AddFolder("Разработка", work.Id);
        var sub = data.AddFolder("Серверы", dev.Id);
        var e = data.Add(new VaultEntry { Title = "GitHub", FolderId = dev.Id });

        data.DeleteFolder(dev.Id);

        var tomb = data.AllFolders.Single(f => f.Id == dev.Id);
        Assert.True(tomb.Deleted);
        Assert.Equal("", tomb.Name);
        Assert.Equal(work.Id, tomb.ParentId);
        Assert.Equal(11, tomb.UpdatedAt);
        Assert.Null(data.FindFolder(dev.Id));

        // Записи не удаляются и не меняются, но эффективно — в «Работа».
        Assert.Equal(dev.Id, data.Find(e.Id)!.FolderId);
        Assert.Equal(e.Id, Assert.Single(data.EntriesIn(work.Id, recursive: false)).Id);
        Assert.Equal(work.Id, data.Resolve().Parents[sub.Id]);
        data.DeleteFolder(dev.Id);   // повторно — без ошибок
    }

    // ---- записи и папки ----

    [Fact]
    public void Add_WithUnknownFolder_Throws()
    {
        var data = new VaultData();
        Assert.Throws<KeyNotFoundException>(() => data.Add(new VaultEntry { FolderId = "nope" }));
    }

    [Fact]
    public void Update_KeepsDanglingFolderFromSync_ButRejectsNewUnknownFolder()
    {
        var data = new VaultData();
        var f = data.AddFolder("f");
        var e = data.Add(new VaultEntry { Title = "x", FolderId = f.Id });
        data.DeleteFolder(f.Id);

        var u = data.Update(e with { Title = "y" });          // folderId не менялся — можно
        Assert.Equal(f.Id, u.FolderId);
        Assert.Throws<KeyNotFoundException>(() => data.Update(u with { FolderId = "other" }));
    }

    [Fact]
    public void MoveEntry_ChangesFolderAndBumpsUpdatedAt()
    {
        var clock = new FakeClock(100);
        var data = new VaultData(clock);
        var f = data.AddFolder("f");
        var e = data.Add(new VaultEntry { Title = "x" });
        var moved = data.MoveEntry(e.Id, f.Id.ToUpperInvariant());
        Assert.Equal(f.Id, moved.FolderId);
        Assert.Equal(101, moved.UpdatedAt);
        Assert.Equal("", data.MoveEntry(e.Id, null).FolderId);
        Assert.Throws<KeyNotFoundException>(() => data.MoveEntry(e.Id, "nope"));
        Assert.Throws<KeyNotFoundException>(() => data.MoveEntry("nope", null));
    }

    [Fact]
    public void DeleteEntry_ClearsFolderId()
    {
        var data = new VaultData();
        var f = data.AddFolder("f");
        var e = data.Add(new VaultEntry { Title = "x", FolderId = f.Id, Tags = ["a"] });
        data.Delete(e.Id);
        var tomb = Assert.Single(data.AllEntries);
        Assert.Equal("", tomb.FolderId);
        Assert.Empty(tomb.Tags);
    }

    [Fact]
    public void EntriesIn_DirectAndRecursive()
    {
        var data = new VaultData();
        var a = data.AddFolder("a");
        var b = data.AddFolder("b", a.Id);
        var inRoot = data.Add(new VaultEntry { Title = "root" });
        var inA = data.Add(new VaultEntry { Title = "a", FolderId = a.Id });
        var inB = data.Add(new VaultEntry { Title = "b", FolderId = b.Id });

        Assert.Equal([inRoot.Id], data.EntriesIn(null, false).Select(e => e.Id));
        Assert.Equal(3, data.EntriesIn(null, true).Count);
        Assert.Equal([inA.Id], data.EntriesIn(a.Id, false).Select(e => e.Id));
        Assert.Equal(new[] { inA.Id, inB.Id }.Order(), data.EntriesIn(a.Id, true).Select(e => e.Id).Order());
        Assert.Throws<KeyNotFoundException>(() => data.EntriesIn("nope", false));
    }

    [Fact]
    public void FolderTree_SortedByNameWithCounts()
    {
        var data = new VaultData();
        var work = data.AddFolder("работа");
        var home = data.AddFolder("Дом");
        var dev = data.AddFolder("Dev", work.Id);
        data.Add(new VaultEntry { FolderId = work.Id });
        data.Add(new VaultEntry { FolderId = dev.Id });
        data.Add(new VaultEntry { FolderId = dev.Id });
        var gone = data.Add(new VaultEntry { FolderId = dev.Id });
        data.Delete(gone.Id);

        var tree = data.FolderTree;
        Assert.Equal(["Дом", "работа"], tree.Select(n => n.Folder.Name));
        var w = tree[1];
        Assert.Equal((1, 3, 1), (w.EntryCount, w.TotalEntryCount, w.Depth));
        var d = Assert.Single(w.Children);
        Assert.Equal((dev.Id, 2, 2, 2), (d.Folder.Id, d.EntryCount, d.TotalEntryCount, d.Depth));
        Assert.Equal((0, 0), (tree[0].EntryCount, tree[0].TotalEntryCount));
        Assert.Equal(home.Id, tree[0].Folder.Id);
    }

    [Fact]
    public void PathOf_ReturnsAncestorsFromRoot()
    {
        var data = new VaultData();
        var work = data.AddFolder("Работа");
        var dev = data.AddFolder("Разработка", work.Id);
        Assert.Equal(["Работа", "Разработка"], data.PathOf(dev.Id).Select(f => f.Name));
        Assert.Empty(data.PathOf(""));
        Assert.Empty(data.PathOf("nope"));
    }

    // ---- теги ----

    [Fact]
    public void Tags_AreNormalizedOnAddAndUpdate()
    {
        var data = new VaultData();
        var e = data.Add(new VaultEntry { Tags = [" Dev", "dev", "", "2FA"] });
        Assert.Equal(["dev", "2fa"], e.Tags);
        Assert.Equal(["важное"], data.Update(e with { Tags = ["ВАЖНОЕ "] }).Tags);
    }

    [Fact]
    public void Tags_TooLong_Throws()
    {
        var data = new VaultData();
        Assert.Throws<ArgumentException>(() => data.Add(new VaultEntry { Tags = [new string('t', 33)] }));
    }

    [Fact]
    public void Tags_CountsByFrequencyThenName()
    {
        var data = new VaultData();
        data.Add(new VaultEntry { Tags = ["web", "2fa"] });
        data.Add(new VaultEntry { Tags = ["2fa"] });
        data.Add(new VaultEntry { Tags = ["bank"] });
        var gone = data.Add(new VaultEntry { Tags = ["bank", "old"] });
        data.Delete(gone.Id);

        Assert.Equal([("2fa", 2), ("bank", 1), ("web", 1)], data.Tags);
    }

    // ---- слияние папок (§5.2) ----

    [Fact]
    public void MergeFolders_NewerWins_DeleteWinsOnTie_NoResurrection()
    {
        Assert.Equal("new", Assert.Single(VaultMerger.MergeFolders([F("a", 1, "old")], [F("a", 2, "new")])).Name);
        Assert.True(Assert.Single(VaultMerger.MergeFolders([F("a", 5, "x")], [F("a", 5, "", deleted: true)])).Deleted);
        Assert.True(Assert.Single(VaultMerger.MergeFolders([F("a", 9, "", deleted: true)], [F("a", 3, "stale")])).Deleted);
    }

    [Fact]
    public void MergeFolders_IsCommutative_TieBreakByNameThenParent()
    {
        VaultFolder[] left = [F("a", 5, "x"), F("b", 1), F("c", 7, "same", "p1")];
        VaultFolder[] right = [F("a", 5, "y"), F("b", 2), F("c", 7, "same", "p2"), F("D", 1)];

        var lr = VaultMerger.MergeFolders(left, right);
        Assert.Equal(lr, VaultMerger.MergeFolders(right, left));
        Assert.Equal(["a", "b", "c", "d"], lr.Select(f => f.Id));
        Assert.Equal("y", lr[0].Name);
        Assert.Equal("p2", lr[2].ParentId);
    }

    [Fact]
    public void MergeEntries_TieBreakIncludesFolderId()
    {
        var a = new VaultEntry { Id = "e", Title = "t", CreatedAt = 1, UpdatedAt = 5, FolderId = "f1" };
        var b = a with { FolderId = "f2" };
        Assert.Equal("f2", Assert.Single(VaultMerger.Merge([a], [b])).FolderId);
        Assert.Equal("f2", Assert.Single(VaultMerger.Merge([b], [a])).FolderId);
    }

    [Fact]
    public void ConcurrentMoves_CreateCycle_ResolvedOnRead()
    {
        // Устройство 1 перенесло A в B, устройство 2 — B в A.
        var clock = new FakeClock(100);
        var baseData = new VaultData(clock);
        var a = baseData.AddFolder("A");
        var b = baseData.AddFolder("B");

        var one = VaultMerger.MergeFolders(baseData.AllFolders, []).ToList();
        one[one.FindIndex(f => f.Id == a.Id)] = a with { ParentId = b.Id, UpdatedAt = 200 };
        var two = VaultMerger.MergeFolders(baseData.AllFolders, []).ToList();
        two[two.FindIndex(f => f.Id == b.Id)] = b with { ParentId = a.Id, UpdatedAt = 200 };

        var merged = VaultMerger.MergeFolders(one, two);
        var r = FolderResolver.Resolve(merged);
        var min = string.CompareOrdinal(a.Id, b.Id) < 0 ? a.Id : b.Id;
        var max = min == a.Id ? b.Id : a.Id;
        Assert.Equal("", r.Parents[min]);
        Assert.Equal(min, r.Parents[max]);
    }

    [Fact]
    public void Entry_Equality_ComparesTagsByValue()
    {
        var a = new VaultEntry { Id = "e", Tags = ["x", "y"] };
        Assert.Equal(a, a with { Tags = new List<string> { "x", "y" } });
        Assert.NotEqual(a, a with { Tags = ["y", "x"] });
    }
}
