using Sanduq.Core;
using Sanduq.Platform.Secrets;

namespace Sanduq.Platform.Tests;

/// <summary>Запасной вариант: общий контракт при разблокированном хранилище.</summary>
public sealed class VaultKeySecretStoreContractTests : SecretStoreContract
{
    private readonly TempDir _tmp = new();
    private readonly Vault _vault = TestVaults.Create();

    protected override ISecretStore CreateStore() => new VaultKeySecretStore(
        new PrivateFileSystem(!OperatingSystem.IsWindows()), new TestPaths(_tmp.Combine("data"), _tmp.Combine("cfg")), () => _vault);

    protected override void Cleanup()
    {
        _vault.Dispose();
        _tmp.Dispose();
    }
}

public sealed class VaultKeySecretStoreTests : IDisposable
{
    private readonly TempDir _tmp = new();
    private readonly PrivateFileSystem _files = new(!OperatingSystem.IsWindows());
    private readonly TestPaths _paths;
    private Vault? _current;

    public VaultKeySecretStoreTests() => _paths = new TestPaths(_tmp.Combine("data"), _tmp.Combine("cfg"));

    private VaultKeySecretStore NewStore() => new(_files, _paths, () => _current);

    private static readonly byte[] Token = "1//refresh-token-example"u8.ToArray();

    [Fact]
    public async Task Is_not_os_backed_and_writes_google_token_bin_in_data_dir()
    {
        using var vault = TestVaults.Create();
        _current = vault;
        var store = NewStore();
        await store.SetAsync("google", Token);

        Assert.False(store.IsOsBacked);
        var path = Path.Combine(_paths.DataDir, "google-token.bin");
        Assert.Equal(path, store.FilePath);
        var bytes = File.ReadAllBytes(path);
        Assert.Equal(Vault.LocalSecretVersion, bytes[0]);
        Assert.False(bytes.AsSpan().IndexOf(Token) >= 0, "plaintext on disk");
        Assert.False(bytes.AsSpan().IndexOf("google"u8) >= 0, "key name on disk");
        if (!OperatingSystem.IsWindows())
            Assert.Equal(PrivateFileSystem.FileMode, File.GetUnixFileMode(path));
    }

    [Fact]
    public async Task Round_trip_survives_lock_and_reopen()
    {
        var vault = TestVaults.Create();
        _current = vault;
        await NewStore().SetAsync("google", Token);
        var json = vault.Save();
        vault.Dispose();

        using var reopened = Vault.Open(json, "correct horse battery staple");
        _current = reopened;
        Assert.Equal(Token, await NewStore().GetAsync("google"));
    }

    [Fact]
    public async Task Unavailable_without_unlock()
    {
        var vault = TestVaults.Create();
        _current = vault;
        var store = NewStore();
        await store.SetAsync("google", Token);

        vault.Lock();
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => store.GetAsync("google"));
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => store.SetAsync("google", Token));
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => store.DeleteAsync("google"));

        _current = null;
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => store.GetAsync("google"));
        Assert.True(File.Exists(store.FilePath));   // файл не тронут
    }

    [Fact]
    public async Task Other_vault_key_cannot_decrypt()
    {
        using var owner = TestVaults.Create();
        using var other = TestVaults.Create();
        _current = owner;
        await NewStore().SetAsync("google", Token);
        var original = File.ReadAllBytes(NewStore().FilePath);

        _current = other;
        Assert.Null(await NewStore().GetAsync("google"));
        Assert.Equal(original, File.ReadAllBytes(NewStore().FilePath));   // чтение не портит файл
    }

    [Fact]
    public async Task Corrupted_file_reads_as_empty_and_is_replaced_on_write()
    {
        using var vault = TestVaults.Create();
        _current = vault;
        var store = NewStore();
        await store.SetAsync("google", Token);
        var bytes = File.ReadAllBytes(store.FilePath);
        bytes[^1] ^= 0xFF;
        File.WriteAllBytes(store.FilePath, bytes);

        Assert.Null(await store.GetAsync("google"));
        await store.SetAsync("google", [5]);
        Assert.Equal(new byte[] { 5 }, await store.GetAsync("google"));
    }

    [Fact]
    public async Task Deleting_last_key_removes_file()
    {
        using var vault = TestVaults.Create();
        _current = vault;
        var store = NewStore();
        await store.SetAsync("a", [1]);
        await store.SetAsync("b", [2]);

        await store.DeleteAsync("a");
        Assert.True(File.Exists(store.FilePath));
        await store.DeleteAsync("b");
        Assert.False(File.Exists(store.FilePath));
    }

    [Fact]
    public async Task Returned_secret_is_a_copy()
    {
        using var vault = TestVaults.Create();
        _current = vault;
        var store = NewStore();
        var secret = (byte[])Token.Clone();
        await store.SetAsync("google", secret);
        Array.Clear(secret);   // вызывающий затирает свою копию — сохранённое не меняется

        var got = (await store.GetAsync("google"))!;
        Assert.Equal(Token, got);
        Array.Clear(got);
        Assert.Equal(Token, await store.GetAsync("google"));
    }

    [Fact]
    public void Map_encoding_round_trips_and_rejects_truncation()
    {
        var map = new Dictionary<string, byte[]>(StringComparer.Ordinal) { ["b"] = [2, 3], ["ключ"] = [], ["a"] = [1] };
        var encoded = VaultKeySecretStore.Encode(map);

        var decoded = VaultKeySecretStore.Decode(encoded)!;
        Assert.Equal(3, decoded.Count);
        Assert.Equal(new byte[] { 2, 3 }, decoded["b"]);
        Assert.Empty(decoded["ключ"]);
        Assert.Equal(new byte[] { 0x01, 0x00, (byte)'a', 0x01, 0, 0, 0, 0x01 }, encoded[..8]);   // порядок Ordinal
        Assert.Empty(VaultKeySecretStore.Decode([])!);
        for (int len = 1; len < encoded.Length; len++)
        {
            var d = VaultKeySecretStore.Decode(encoded.AsSpan(0, len));
            Assert.True(d is null || len == 8 || len == 8 + 2 + 1 + 4 + 2, $"len {len}");
        }
    }

    public void Dispose() => _tmp.Dispose();
}
