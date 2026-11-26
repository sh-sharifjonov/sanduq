using Sanduq.Core.Model;
using Sanduq.Core.Sync;
using Xunit;

namespace Sanduq.Core.Tests;

public class VaultDataAndMergeTests
{
    private static VaultEntry E(string id, long updated, string title = "t", bool deleted = false) =>
        new() { Id = id, Title = title, CreatedAt = 1, UpdatedAt = updated, Deleted = deleted };

    [Fact]
    public void Delete_CreatesTombstoneWithoutSecrets()
    {
        var data = new VaultData(new FakeClock(100));
        var e = data.Add(new VaultEntry { Title = "x", Password = "secret" });
        data.Delete(e.Id);

        Assert.Empty(data.Entries);
        var tomb = Assert.Single(data.AllEntries);
        Assert.True(tomb.Deleted);
        Assert.Equal("", tomb.Password);
        Assert.Equal("", tomb.Title);
        Assert.Equal(e.Id, tomb.Id);
    }

    [Fact]
    public void Update_TimestampIsMonotonic_EvenIfClockGoesBack()
    {
        var clock = new FakeClock(1_000);
        var data = new VaultData(clock);
        var e = data.Add(new VaultEntry { Title = "a" });
        clock.NowMs = 500;   // часы ушли назад
        var u = data.Update(e with { Title = "b" });
        Assert.Equal(1_001, u.UpdatedAt);
        Assert.Equal(e.CreatedAt, u.CreatedAt);
    }

    [Fact]
    public void Update_UnknownEntry_Throws()
    {
        var data = new VaultData();
        Assert.Throws<KeyNotFoundException>(() => data.Update(new VaultEntry { Id = "nope" }));
    }

    [Fact]
    public void Merge_NewerWins()
    {
        var merged = VaultMerger.Merge([E("a", 1, "old")], [E("a", 2, "new")]);
        Assert.Equal("new", Assert.Single(merged).Title);
    }

    [Fact]
    public void Merge_DeleteWinsOnTie()
    {
        var merged = VaultMerger.Merge([E("a", 5, "edit")], [E("a", 5, "", deleted: true)]);
        Assert.True(Assert.Single(merged).Deleted);
    }

    [Fact]
    public void Merge_DeletedEntryDoesNotResurrect()
    {
        var merged = VaultMerger.Merge([E("a", 10, "", deleted: true)], [E("a", 3, "stale")]);
        Assert.True(Assert.Single(merged).Deleted);
    }

    [Fact]
    public void Merge_IsCommutative()
    {
        VaultEntry[] left = [E("a", 5, "x"), E("b", 1, "b1"), E("c", 7, "c")];
        VaultEntry[] right = [E("a", 5, "y"), E("b", 2, "b2"), E("d", 1, "d")];

        var lr = VaultMerger.Merge(left, right);
        var rl = VaultMerger.Merge(right, left);
        Assert.Equal(lr, rl);
        Assert.Equal(new[] { "a", "b", "c", "d" }, lr.Select(e => e.Id).ToArray());
        Assert.Equal("y", lr[0].Title);   // "y" > "x" ординально
    }

    [Fact]
    public void Merge_NormalizesIdCase()
    {
        var merged = VaultMerger.Merge([E("ABC", 1)], [E("abc", 2, "new")]);
        Assert.Equal("new", Assert.Single(merged).Title);
    }
}
