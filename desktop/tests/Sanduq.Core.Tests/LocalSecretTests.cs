using Sanduq.Core.Crypto;

namespace Sanduq.Core.Tests;

public class LocalSecretTests
{
    private static readonly byte[] Secret = [1, 2, 3, 250, 0, 7];

    [Fact]
    public void Seal_then_open_round_trips()
    {
        using var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        var sealedSecret = vault.SealLocalSecret(Secret, "google-token");

        Assert.Equal(Vault.LocalSecretVersion, sealedSecret[0]);
        Assert.Equal(1 + VaultCrypto.NonceBytes + Secret.Length + VaultCrypto.TagBytes, sealedSecret.Length);
        Assert.Equal(Secret, vault.TryOpenLocalSecret(sealedSecret, "google-token"));
    }

    [Fact]
    public void Each_seal_uses_a_fresh_nonce()
    {
        using var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        Assert.NotEqual(vault.SealLocalSecret(Secret, "x"), vault.SealLocalSecret(Secret, "x"));
    }

    [Fact]
    public void Other_vault_key_or_purpose_cannot_open()
    {
        using var a = Vault.Create("correct horse battery", TestSupport.FastKdf);
        using var b = Vault.Create("correct horse battery", TestSupport.FastKdf);
        var sealedSecret = a.SealLocalSecret(Secret, "google-token");

        Assert.Null(b.TryOpenLocalSecret(sealedSecret, "google-token"));
        Assert.Null(a.TryOpenLocalSecret(sealedSecret, "other-purpose"));
    }

    [Fact]
    public void Tampered_truncated_or_unknown_version_returns_null()
    {
        using var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        var sealedSecret = vault.SealLocalSecret(Secret, "t");

        var tampered = (byte[])sealedSecret.Clone();
        tampered[^1] ^= 1;
        var wrongVersion = (byte[])sealedSecret.Clone();
        wrongVersion[0] = 2;

        Assert.Null(vault.TryOpenLocalSecret(tampered, "t"));
        Assert.Null(vault.TryOpenLocalSecret(wrongVersion, "t"));
        Assert.Null(vault.TryOpenLocalSecret(sealedSecret[..10], "t"));
        Assert.Null(vault.TryOpenLocalSecret([], "t"));
    }

    [Fact]
    public void Survives_password_change_and_reopen()
    {
        using var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        var sealedSecret = vault.SealLocalSecret(Secret, "google-token");
        vault.ChangePassword("another long password", TestSupport.FastKdf);
        using var reopened = Vault.Open(vault.Save(), "another long password");

        Assert.Equal(Secret, reopened.TryOpenLocalSecret(sealedSecret, "google-token"));
    }

    [Fact]
    public void Locked_vault_throws()
    {
        var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        var sealedSecret = vault.SealLocalSecret(Secret, "t");
        vault.Lock();

        Assert.Throws<InvalidOperationException>(() => vault.SealLocalSecret(Secret, "t"));
        Assert.Throws<InvalidOperationException>(() => vault.TryOpenLocalSecret(sealedSecret, "t"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("Google")]
    [InlineData("a/b")]
    [InlineData("пароль")]
    public void Invalid_purpose_is_rejected(string purpose)
    {
        using var vault = Vault.Create("correct horse battery", TestSupport.FastKdf);
        Assert.Throws<ArgumentException>(() => vault.SealLocalSecret(Secret, purpose));
    }
}
