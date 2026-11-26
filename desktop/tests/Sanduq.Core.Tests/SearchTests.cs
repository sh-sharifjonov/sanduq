using System.Text;
using System.Text.Json;
using Sanduq.Core.Model;

namespace Sanduq.Core.Tests;

/// <summary>Поиск <see cref="VaultData.Search"/>; общие с TS векторы — test-vectors/search.json.</summary>
public class SearchTests
{
    private static readonly JsonElement Root = LoadVectors();

    private static JsonElement LoadVectors()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var path = Path.Combine(dir.FullName, "test-vectors", "search.json");
            if (File.Exists(path)) return JsonDocument.Parse(File.ReadAllText(path)).RootElement.Clone();
        }
        throw new FileNotFoundException("test-vectors/search.json not found above the test directory.");
    }

    /// <summary>Записи вектора — как из файла: через разбор полезной нагрузки, с нормализацией.</summary>
    private static VaultData LoadData() =>
        VaultData.FromUtf8Json(Encoding.UTF8.GetBytes(
            $$"""{"schema":1,"entries":{{Root.GetProperty("entries").GetRawText()}}}"""));

    public static TheoryData<string> Cases()
    {
        var data = new TheoryData<string>();
        foreach (var c in Root.GetProperty("cases").EnumerateArray()) data.Add(c.GetProperty("name").GetString()!);
        return data;
    }

    [Theory]
    [MemberData(nameof(Cases))]
    public void Search_MatchesVector(string name)
    {
        var c = Root.GetProperty("cases").EnumerateArray().Single(x => x.GetProperty("name").GetString() == name);
        var expect = c.GetProperty("expect").Deserialize<List<string>>()!;

        var got = LoadData().Search(c.GetProperty("query").GetString());

        Assert.Equal(expect, got.Select(e => e.Id));
    }

    [Fact]
    public void Search_NullQuery_ReturnsAllLive()
    {
        var data = LoadData();
        Assert.Equal(data.Entries, data.Search(null));
    }

    [Fact]
    public void Search_SeesEditsAndDeletes()
    {
        var data = new VaultData();
        var a = data.Add(new VaultEntry { Title = "Alpha" });
        data.Add(new VaultEntry { Title = "Beta", Tags = ["alpha-tag"] });

        Assert.Equal(2, data.Search("ALPHA").Count);
        data.Update(a with { Title = "Gamma" });
        Assert.Equal(["Beta"], data.Search("alpha").Select(e => e.Title));
        Assert.Equal(["Gamma"], data.Search("gam").Select(e => e.Title));
        data.Delete(a.Id);
        Assert.Empty(data.Search("gamma"));
    }

    [Fact]
    public void Search_DoesNotMatchPasswordOrNotes()
    {
        var data = new VaultData();
        data.Add(new VaultEntry { Title = "t", Password = "hunter2", Notes = "my notes" });
        Assert.Empty(data.Search("hunter2"));
        Assert.Empty(data.Search("notes"));
    }
}
