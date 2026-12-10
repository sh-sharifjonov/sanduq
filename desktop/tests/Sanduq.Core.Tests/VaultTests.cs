using System.Text.Json.Nodes;
using Sanduq.Core.Crypto;
using Sanduq.Core.Model;
using Xunit;
using static Sanduq.Core.Tests.TestSupport;

namespace Sanduq.Core.Tests;

public class VaultTests
{
    private const string Password = "Мой-пароль ✓ 2026";

    [Fact]
    public void Roundtrip_PreservesEntries()
    {
        string json;
        using (var vault = Vault.Create(Password, FastKdf))
        {
            vault.Data.Add(new VaultEntry
            {
                Title = "GitHub", Username = "shuhrat", Password = "p@ss\"w0rd\\\n",
                Url = "https://github.com", Notes = "заметка", Tags = ["dev", "work"],
            });
            json = vault.Save();
        }

        using var opened = Vault.Open(json, Password);
        var e = Assert.Single(opened.Data.Entries);
        Assert.Equal("GitHub", e.Title);
        Assert.Equal("p@ss\"w0rd\\\n", e.Password);
        Assert.Equal("заметка", e.Notes);
        Assert.Equal(new[] { "dev", "work" }, e.Tags);
    }

    [Fact]
    public void Open_WithWrongPassword_Throws()
    {
        using var vault = Vault.Create(Password, FastKdf);
        var json = vault.Save();
        Assert.Throws<WrongPasswordException>(() => Vault.Open(json, Password + "x"));
    }

    [Fact]
    public void Password_IsNormalizedToNfc()
    {
        using var vault = Vault.Create("café", FastKdf);      // é одним символом
        var json = vault.Save();
        using var opened = Vault.Open(json, "café");          // e + комбинирующий акцент
        Assert.False(opened.IsLocked);
    }

    [Fact]
    public void Save_UsesFreshNonceEveryTime()
    {
        using var vault = Vault.Create(Password, FastKdf);
        var a = JsonNode.Parse(vault.Save())!["data"]!["nonce"]!.GetValue<string>();
        var b = JsonNode.Parse(vault.Save())!["data"]!["nonce"]!.GetValue<string>();
        Assert.NotEqual(a, b);
    }

    [Fact]
    public void TamperedData_IsRejected()
    {
        using var vault = Vault.Create(Password, FastKdf);
        var node = JsonNode.Parse(vault.Save())!;
        var ct = Convert.FromBase64String(node["data"]!["ct"]!.GetValue<string>());
        ct[0] ^= 1;
        node["data"]!["ct"] = Convert.ToBase64String(ct);

        Assert.Throws<VaultFormatException>(() => Vault.Open(node.ToJsonString(), Password));
    }

    [Fact]
    public void TamperedHeader_IsRejected()
    {
        // Злоумышленник ослабляет KDF — KEK другой, ключ не разворачивается.
        using var vault = Vault.Create(Password, new KdfParams(2, KdfParams.MinMem));
        var node = JsonNode.Parse(vault.Save())!;
        node["kdf"]!["ops"] = 1;
        Assert.Throws<WrongPasswordException>(() => Vault.Open(node.ToJsonString(), Password));
    }

    [Theory]
    [InlineData(0, 64L * 1024 * 1024)]
    [InlineData(3, 100L * 1024 * 1024 * 1024)]   // 100 GiB — DoS
    [InlineData(3, 1024)]
    public void Open_RejectsKdfOutOfRange(int ops, long mem)
    {
        using var vault = Vault.Create(Password, FastKdf);
        var node = JsonNode.Parse(vault.Save())!;
        node["kdf"]!["ops"] = ops;
        node["kdf"]!["mem"] = mem;
        Assert.Throws<VaultFormatException>(() => Vault.Open(node.ToJsonString(), Password));
    }

    [Theory]
    [InlineData("format", "keepass")]
    [InlineData("version", 2)]
    public void Open_RejectsUnknownFormat(string field, object value)
    {
        using var vault = Vault.Create(Password, FastKdf);
        var node = JsonNode.Parse(vault.Save())!;
        node[field] = JsonValue.Create(value);
        Assert.Throws<VaultFormatException>(() => Vault.Open(node.ToJsonString(), Password));
    }

    [Fact]
    public void Open_RejectsGarbage()
    {
        Assert.Throws<VaultFormatException>(() => Vault.Open("not json", Password));
        Assert.Throws<VaultFormatException>(() => Vault.Open("{}", Password));
    }

    [Fact]
    public void ChangePassword_KeepsDataAndReplacesPassword()
    {
        string json;
        using (var vault = Vault.Create(Password, FastKdf))
        {
            vault.Data.Add(new VaultEntry { Title = "Bank" });
            vault.ChangePassword("new-password");
            json = vault.Save();
        }

        Assert.Throws<WrongPasswordException>(() => Vault.Open(json, Password));
        using var opened = Vault.Open(json, "new-password");
        Assert.Equal("Bank", Assert.Single(opened.Data.Entries).Title);
    }

    [Fact]
    public void Lock_WipesKey()
    {
        var vault = Vault.Create(Password, FastKdf);
        vault.Lock();
        Assert.True(vault.IsLocked);
        Assert.Throws<InvalidOperationException>(() => vault.Save());
    }

    [Fact]
    public void MergeFrom_CombinesChangesFromTwoDevices()
    {
        var clock = new FakeClock(1_000);
        using var desktop = Vault.Create(Password, FastKdf, clock);
        var shared = desktop.Data.Add(new VaultEntry { Title = "Mail", Password = "old" });
        var initial = desktop.Save();

        // Android: открыл ту же версию, поменял пароль Mail и добавил запись.
        using var phone = Vault.Open(initial, Password, clock);
        clock.NowMs = 2_000;
        phone.Data.Update(shared with { Password = "from-phone" });
        phone.Data.Add(new VaultEntry { Title = "Wi-Fi" });
        var phoneJson = phone.Save();

        // Desktop параллельно добавил свою запись, затем при загрузке увидел конфликт.
        clock.NowMs = 1_500;
        desktop.Data.Add(new VaultEntry { Title = "Server" });
        desktop.MergeFrom(phoneJson, Password);

        var titles = desktop.Data.Entries.Select(e => e.Title).Order().ToArray();
        Assert.Equal(new[] { "Mail", "Server", "Wi-Fi" }, titles);
        Assert.Equal("from-phone", desktop.Data.Find(shared.Id)!.Password);
    }

    [Fact]
    public void MergeFrom_ForeignVault_Throws()
    {
        using var a = Vault.Create(Password, FastKdf);
        using var b = Vault.Create(Password, FastKdf);
        Assert.Throws<VaultException>(() => a.MergeFrom(b.Save(), Password));
    }

    [Fact]
    public void MergeFrom_AdoptsRemotePasswordChange()
    {
        using var desktop = Vault.Create(Password, FastKdf);
        var initial = desktop.Save();

        using var phone = Vault.Open(initial, Password);
        phone.ChangePassword("changed-on-phone");
        var phoneJson = phone.Save();

        desktop.MergeFrom(phoneJson, "changed-on-phone");
        var merged = desktop.Save();
        Assert.Throws<WrongPasswordException>(() => Vault.Open(merged, Password));
        using var _ = Vault.Open(merged, "changed-on-phone");
    }

    [Fact]
    public void Roundtrip_PreservesFolders()
    {
        string json;
        string workId, devId, goneId;
        using (var vault = Vault.Create(Password, FastKdf))
        {
            workId = vault.Data.AddFolder("Работа").Id;
            devId = vault.Data.AddFolder("Разработка", workId).Id;
            goneId = vault.Data.AddFolder("Старое").Id;
            vault.Data.DeleteFolder(goneId);
            vault.Data.Add(new VaultEntry { Title = "GitHub", FolderId = devId });
            json = vault.Save();
        }

        using var opened = Vault.Open(json, Password);
        Assert.Equal(3, opened.Data.AllFolders.Count);
        Assert.Equal(workId, opened.Data.FindFolder(devId)!.ParentId);
        Assert.True(opened.Data.AllFolders.Single(f => f.Id == goneId).Deleted);
        Assert.Equal(devId, Assert.Single(opened.Data.Entries).FolderId);
    }

    [Fact]
    public void Payload_WithoutFoldersAndFolderId_ReadsAsRoot()
    {
        var json = """{"schema":1,"entries":[{"id":"A1","title":"x","tags":[" X ","x"],"createdAt":1,"updatedAt":1}],"extra":true}"""u8.ToArray();
        var data = VaultData.FromUtf8Json(json);
        Assert.Empty(data.AllFolders);
        var e = Assert.Single(data.Entries);
        Assert.Equal(("a1", ""), (e.Id, e.FolderId));
        Assert.Equal(["x"], e.Tags);
        Assert.Empty(data.FolderTree);
    }

    [Theory]
    [InlineData("""{"schema":1,"entries":[{"id":"a1","password":hunter2-payload}]}""")]
    [InlineData("""{"schema":1,"entries":[{"id":"a1","createdAt":"hunter2-payload"}]}""")]
    [InlineData("""{"schema":1,"entries":[{"id":"a1","password":"hunter2-payload""")]
    public void InvalidPayload_ErrorMessageHasNoPayloadText(string payload)
    {
        var ex = Assert.Throws<VaultFormatException>(
            () => VaultData.FromUtf8Json(System.Text.Encoding.UTF8.GetBytes(payload)));
        Assert.StartsWith("Invalid payload at $", ex.Message);
        Assert.DoesNotContain("hunter", ex.Message);
        Assert.DoesNotContain("'h'", ex.Message); // JsonException цитирует символ: "'h' is an invalid start of a value"
        Assert.Null(ex.InnerException);
    }

    [Fact]
    public void MergeFrom_FolderDeletedOnOneDevice_EntryAddedOnOther_IsNotLost()
    {
        var clock = new FakeClock(1_000);
        using var desktop = Vault.Create(Password, FastKdf, clock);
        var work = desktop.Data.AddFolder("Работа");
        var dev = desktop.Data.AddFolder("Разработка", work.Id);
        var initial = desktop.Save();

        using var phone = Vault.Open(initial, Password, clock);
        clock.NowMs = 2_000;
        var e = phone.Data.Add(new VaultEntry { Title = "GitHub", FolderId = dev.Id });
        var phoneJson = phone.Save();

        desktop.Data.DeleteFolder(dev.Id);
        desktop.MergeFrom(phoneJson, Password);

        Assert.Null(desktop.Data.FindFolder(dev.Id));
        Assert.Equal(e.Id, Assert.Single(desktop.Data.EntriesIn(work.Id, recursive: false)).Id);
        Assert.Equal(1, desktop.Data.FolderTree.Single().TotalEntryCount);
    }
}
