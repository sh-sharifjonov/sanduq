using Sanduq.Platform.Secrets;

namespace Sanduq.Platform.Tests;

/// <summary>Windows: реальный DPAPI во временном каталоге.</summary>
public sealed class DpapiSecretStoreTests : SecretStoreContract
{
    private readonly TempDir _tmp = new();

    protected override ISecretStore CreateStore()
    {
        Skip.IfNot(OperatingSystem.IsWindows(), "DPAPI is Windows only");
        return new DpapiSecretStore(new PrivateFileSystem(useUnixModes: false), _tmp.Combine("secrets"));
    }

    [SkippableFact]
    public async Task Blob_on_disk_is_not_plaintext_and_is_bound_to_key()
    {
        var store = CreateStore();
        byte[] secret = [0x53, 0x41, 0x4E, 0x44, 0x55, 0x51, 0x21, 0x21];
        await store.SetAsync(Prefix + "x", secret);
        await store.SetAsync(Prefix + "y", [1]);
        var xFile = Path.Combine(_tmp.Combine("secrets"), SecretKey.FileName(Prefix + "x", ".dpapi"));
        var yFile = Path.Combine(_tmp.Combine("secrets"), SecretKey.FileName(Prefix + "y", ".dpapi"));

        Assert.False(File.ReadAllBytes(xFile).AsSpan().IndexOf(secret) >= 0, "plaintext on disk");

        // Блоб ключа x, подложенный под ключ y, не расшифруется: энтропия DPAPI включает ключ.
        File.Copy(xFile, yFile, overwrite: true);
        await Assert.ThrowsAsync<SecretStoreException>(() => store.GetAsync(Prefix + "y"));
    }

    protected override void Cleanup() => _tmp.Dispose();
}

/// <summary>macOS: реальный login keychain, отдельный service на прогон, элементы удаляются.</summary>
public sealed class KeychainSecretStoreTests : SecretStoreContract
{
    protected override ISecretStore CreateStore()
    {
        Skip.IfNot(OperatingSystem.IsMacOS(), "Keychain is macOS only");
        Skip.If(Environment.GetEnvironmentVariable("SANDUQ_SKIP_KEYCHAIN_TESTS") == "1", "disabled by SANDUQ_SKIP_KEYCHAIN_TESTS");
        var store = new KeychainSecretStore("Sanduq.Tests");
        try { store.GetAsync("sanduq-probe").GetAwaiter().GetResult(); }
        catch (SecretStoreException) { Skip.If(true, "keychain is not accessible (headless/locked)"); }
        return store;
    }
}

/// <summary>
/// Linux: настоящий Secret Service на сессионной шине (GNOME Keyring / KWallet). Пропускается, если
/// сервиса нет (в CI его нет) или связка заблокирована. Атрибут application — тестовый.
/// </summary>
public sealed class SecretServiceStoreTests : SecretStoreContract
{
    private const string TestApplication = "sanduq-tests";

    protected override ISecretStore CreateStore()
    {
        Skip.IfNot(OperatingSystem.IsLinux(), "Secret Service is Linux only");
        var store = SecretServiceStore.TryConnectAsync(TestApplication, TimeSpan.FromSeconds(3)).GetAwaiter().GetResult();
        Skip.If(store is null, "no Secret Service on the session bus");
        Skip.IfNot(DefaultCollectionUnlocked(store!), "default keyring is locked (would show a prompt)");
        return store!;
    }

    private static bool DefaultCollectionUnlocked(ISecretStore store)
    {
        // Чтение несуществующего ключа не вызывает диалог; запись в заблокированную связку — вызвала бы.
        try
        {
            return ((SecretServiceStore)store).IsDefaultCollectionUnlockedAsync().GetAwaiter().GetResult();
        }
        catch (SecretStoreException) { return false; }
    }

    [SkippableFact]
    public void Store_is_os_backed()
    {
        Assert.True(CreateStore().IsOsBacked);
    }
}
