using Sanduq.Core.Model;
using Xunit.Sdk;

namespace Sanduq.Core.Tests;

/// <summary>ToString записи не раскрывает пароль и заметки (SECURITY.md: секреты не попадают в логи).</summary>
public class EntryToStringTests
{
    private const string Secret = "s3cr3t-Пароль-😀";
    private const string SecretNotes = "PIN 4321, ответ на вопрос";

    private static VaultEntry Sample(string password = Secret) => new()
    {
        Id = "0f8c2a1e-0000-4000-8000-000000000001", Title = "GitHub", Username = "shuhrat",
        Password = password, Url = "https://github.com", Notes = SecretNotes, Tags = ["dev", "2fa"],
        CreatedAt = 1, UpdatedAt = 2,
    };

    [Fact]
    public void ToString_MasksPasswordAndNotes_KeepsOtherFields()
    {
        var s = Sample().ToString();

        Assert.DoesNotContain(Secret, s);
        Assert.DoesNotContain(SecretNotes, s);
        Assert.DoesNotContain("PIN", s);
        Assert.Contains("0f8c2a1e-0000-4000-8000-000000000001", s);
        Assert.Contains("Title = GitHub", s);
        Assert.Contains("Username = shuhrat", s);
        Assert.Contains("Url = https://github.com", s);
        Assert.Contains("Tags = [dev, 2fa]", s);
        Assert.Contains("Password = ***", s);
        Assert.Contains("Notes = ***", s);
        Assert.StartsWith("VaultEntry { ", s);
    }

    [Fact]
    public void ToString_DoesNotRevealPasswordLengthOrEmptiness()
    {
        Assert.Equal(Sample("a").ToString(), Sample(new string('a', 100)).ToString());
        Assert.Equal(Sample("").ToString(), Sample("x").ToString());
    }

    [Fact]
    public void XunitAssertEqualMessage_DoesNotRevealSecrets()
    {
        var a = Sample();
        var b = Sample("other-secret-value") with { Notes = "other notes" };

        var single = Assert.ThrowsAny<XunitException>(() => Assert.Equal(a, b));
        var list = Assert.ThrowsAny<XunitException>(() => Assert.Equal(new[] { a }, new[] { b }));

        foreach (var message in new[] { single.Message, list.Message })
        {
            Assert.Contains("VaultEntry { Id = ", message);   // xUnit форматирует запись через ToString
            Assert.DoesNotContain(Secret, message);
            Assert.DoesNotContain("other-secret-value", message);
            Assert.DoesNotContain(SecretNotes, message);
            Assert.DoesNotContain("other notes", message);
        }
    }

    [Fact]
    public void Equality_StillComparesSecrets()
    {
        Assert.NotEqual(Sample(), Sample("different"));
        Assert.Equal(Sample(), Sample());
    }
}
