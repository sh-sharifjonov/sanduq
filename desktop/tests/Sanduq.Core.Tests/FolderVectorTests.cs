using System.Text.Json;
using Sanduq.Core.Model;

namespace Sanduq.Core.Tests;

/// <summary>Общие с TS векторы: test-vectors/folders-and-tags.json (VAULT_FORMAT.md §4.1).</summary>
public class FolderVectorTests
{
    private static readonly JsonElement Root = LoadVectors();

    private static JsonElement LoadVectors()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var path = Path.Combine(dir.FullName, "test-vectors", "folders-and-tags.json");
            if (File.Exists(path)) return JsonDocument.Parse(File.ReadAllText(path)).RootElement.Clone();
        }
        throw new FileNotFoundException("test-vectors/folders-and-tags.json not found above the test directory.");
    }

    public static TheoryData<string> ResolveCases()
    {
        var data = new TheoryData<string>();
        foreach (var c in Root.GetProperty("resolve").EnumerateArray()) data.Add(c.GetProperty("name").GetString()!);
        return data;
    }

    private static Dictionary<string, T> Map<T>(JsonElement obj) =>
        obj.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.Deserialize<T>()!);

    [Theory]
    [MemberData(nameof(ResolveCases))]
    public void Resolve_MatchesVector(string name)
    {
        var c = Root.GetProperty("resolve").EnumerateArray().Single(x => x.GetProperty("name").GetString() == name);
        var folders = c.GetProperty("folders").Deserialize<List<VaultFolder>>()!;
        var entries = c.GetProperty("entries").Deserialize<List<VaultEntry>>()!;
        var expect = c.GetProperty("expect");

        var r = FolderResolver.Resolve(folders);

        Assert.Equal(Map<string>(expect.GetProperty("parents")).OrderBy(p => p.Key), r.Parents.OrderBy(p => p.Key));
        Assert.Equal(Map<int>(expect.GetProperty("depths")).OrderBy(p => p.Key), r.Depths.OrderBy(p => p.Key));
        Assert.Equal(Map<string>(expect.GetProperty("entryFolders")).OrderBy(p => p.Key),
            entries.ToDictionary(e => e.Id, e => r.FolderOf(e.FolderId)).OrderBy(p => p.Key));
    }

    [Fact]
    public void Resolve_IsIndependentOfInputOrder()
    {
        foreach (var c in Root.GetProperty("resolve").EnumerateArray())
        {
            var folders = c.GetProperty("folders").Deserialize<List<VaultFolder>>()!;
            var a = FolderResolver.Resolve(folders);
            var b = FolderResolver.Resolve(Enumerable.Reverse(folders));
            Assert.Equal(a.Parents.OrderBy(p => p.Key), b.Parents.OrderBy(p => p.Key));
        }
    }

    [Fact]
    public void Tags_NormalizeAsInVectors()
    {
        foreach (var c in Root.GetProperty("tags").EnumerateArray())
        {
            var input = c.GetProperty("input").Deserialize<List<string>>()!;
            var expect = c.GetProperty("expect").Deserialize<List<string>>()!;
            Assert.Equal(expect, VaultEntry.NormalizeTags(input));
        }
    }
}
