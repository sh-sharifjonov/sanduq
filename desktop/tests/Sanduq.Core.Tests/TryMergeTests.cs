using System.Text.Json.Nodes;
using Sanduq.Core.Model;
using static Sanduq.Core.Tests.TestSupport;

namespace Sanduq.Core.Tests;

/// <summary>Vault.TryMergeFrom — слияние без пароля (ARCHITECTURE.md §2, SYNC.md).</summary>
public class TryMergeTests
{
    private const string Password = "пароль-1";

    /// <summary>Две копии одного хранилища: «desktop» и «phone», открытые из одного файла.</summary>
    private static (Vault Desktop, Vault Phone, FakeClock Clock) TwoDevices()
    {
        var clock = new FakeClock(1_000);
        var desktop = Vault.Create(Password, FastKdf, clock);
        desktop.Data.Add(new VaultEntry { Title = "Mail" });
        var phone = Vault.Open(desktop.Save(), Password, clock);
        clock.NowMs = 2_000;
        return (desktop, phone, clock);
    }

    [Fact]
    public void SameHeader_MergesWithoutPassword_EntriesAndFolders()
    {
        var (desktop, phone, _) = TwoDevices();
        using var _d = desktop; using var _p = phone;
        var f = phone.Data.AddFolder("Работа");
        phone.Data.Add(new VaultEntry { Title = "Wi-Fi", FolderId = f.Id });
        desktop.Data.Add(new VaultEntry { Title = "Server" });

        Assert.Equal(MergeOutcome.Merged, desktop.TryMergeFrom(phone.Save()));

        Assert.Equal(["Mail", "Server", "Wi-Fi"], desktop.Data.Entries.Select(e => e.Title).Order());
        Assert.Equal("Работа", Assert.Single(desktop.Data.Folders).Name);
        using var reopened = Vault.Open(desktop.Save(), Password);   // пароль не изменился
        Assert.Equal(3, reopened.Data.Entries.Count);
    }

    [Fact]
    public void PasswordChangedElsewhere_ChangesNothing_ThenMergeFromWithPassword()
    {
        var (desktop, phone, _) = TwoDevices();
        using var _d = desktop; using var _p = phone;
        phone.Data.Add(new VaultEntry { Title = "Wi-Fi" });
        phone.ChangePassword("пароль-2");
        var phoneJson = phone.Save();
        var before = desktop.Data.AllEntries;

        Assert.Equal(MergeOutcome.PasswordChangedElsewhere, desktop.TryMergeFrom(phoneJson));
        Assert.Equal(before, desktop.Data.AllEntries);
        using (var _ = Vault.Open(desktop.Save(), Password)) { }        // заголовок не тронут

        desktop.MergeFrom(phoneJson, "пароль-2");
        Assert.Equal(2, desktop.Data.Entries.Count);
        Assert.Throws<WrongPasswordException>(() => Vault.Open(desktop.Save(), Password));
    }

    [Fact]
    public void PasswordChangedHere_RemoteWithOldHeader_MergesAndKeepsNewPassword()
    {
        // Здесь сменили пароль и ещё не загрузили; на другом устройстве под старым паролем — правка.
        var (desktop, phone, _) = TwoDevices();
        using var _d = desktop; using var _p = phone;
        desktop.ChangePassword("пароль-2");
        phone.Data.Add(new VaultEntry { Title = "Wi-Fi" });

        Assert.Equal(MergeOutcome.Merged, desktop.TryMergeFrom(phone.Save()));

        var merged = desktop.Save();
        Assert.Throws<WrongPasswordException>(() => Vault.Open(merged, Password));
        using var reopened = Vault.Open(merged, "пароль-2");
        Assert.Equal(2, reopened.Data.Entries.Count);
    }

    [Fact]
    public void AfterMergeFromWithPassword_OwnOldHeaderStillMergesWithoutPassword()
    {
        var (desktop, phone, _) = TwoDevices();
        using var _d = desktop; using var _p = phone;
        var stale = desktop.Save();                     // старая версия под паролем-1
        phone.ChangePassword("пароль-2");
        desktop.MergeFrom(phone.Save(), "пароль-2");

        Assert.Equal(MergeOutcome.Merged, desktop.TryMergeFrom(stale));
        using var _ = Vault.Open(desktop.Save(), "пароль-2");
    }

    [Fact]
    public void ForeignVault_IsPasswordChangedElsewhere_AndMergeFromRejectsIt()
    {
        using var a = Vault.Create(Password, FastKdf);
        using var b = Vault.Create(Password, FastKdf);
        var foreign = b.Save();
        Assert.Equal(MergeOutcome.PasswordChangedElsewhere, a.TryMergeFrom(foreign));
        Assert.Throws<VaultException>(() => a.MergeFrom(foreign, Password));
    }

    [Fact]
    public void TamperedData_WithSameHeader_Throws_AndChangesNothing()
    {
        var (desktop, phone, _) = TwoDevices();
        using var _d = desktop; using var _p = phone;
        phone.Data.Add(new VaultEntry { Title = "Wi-Fi" });
        var node = JsonNode.Parse(phone.Save())!;
        var ct = Convert.FromBase64String(node["data"]!["ct"]!.GetValue<string>());
        ct[0] ^= 1;
        node["data"]!["ct"] = Convert.ToBase64String(ct);
        var before = desktop.Data.AllEntries;

        Assert.Throws<VaultFormatException>(() => desktop.TryMergeFrom(node.ToJsonString()));
        Assert.Equal(before, desktop.Data.AllEntries);
    }

    [Fact]
    public void Garbage_Throws()
    {
        using var v = Vault.Create(Password, FastKdf);
        Assert.Throws<VaultFormatException>(() => v.TryMergeFrom("{not json"));
    }

    [Fact]
    public void Locked_Throws()
    {
        var v = Vault.Create(Password, FastKdf);
        var json = v.Save();
        v.Lock();
        Assert.Throws<InvalidOperationException>(() => v.TryMergeFrom(json));
    }
}
