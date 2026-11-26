namespace Sanduq.Platform.Tests;

/// <summary>
/// Общее поведение любого <see cref="ISecretStore"/>. Наследник создаёт хранилище или вызывает
/// <c>Skip</c> (не та ОС / нет сервиса). Секреты тестов — случайные байты, в вывод не печатаются.
/// </summary>
public abstract class SecretStoreContract : IDisposable
{
    /// <summary>Уникальный префикс: тесты не пересекаются с настоящими секретами и друг с другом.</summary>
    protected readonly string Prefix = "sanduq-test-" + Guid.NewGuid().ToString("N") + "/";
    private readonly List<string> _usedKeys = [];
    private ISecretStore? _store;

    protected abstract ISecretStore CreateStore();

    private ISecretStore Store => _store ??= CreateStore();

    private string Key(string name)
    {
        var key = Prefix + name;
        _usedKeys.Add(key);
        return key;
    }

    [SkippableFact]
    public async Task Missing_key_returns_null()
    {
        Assert.Null(await Store.GetAsync(Key("missing")));
    }

    [SkippableFact]
    public async Task Set_then_get_round_trips_binary_secret()
    {
        var secret = System.Security.Cryptography.RandomNumberGenerator.GetBytes(300);
        secret[0] = 0;
        var key = Key("token");
        await Store.SetAsync(key, secret);
        Assert.True(secret.SequenceEqual((await Store.GetAsync(key))!), "secret mismatch");
    }

    [SkippableFact]
    public async Task Set_overwrites_and_keys_are_independent()
    {
        var a = Key("a");
        var b = Key("b");
        await Store.SetAsync(a, [1, 1]);
        await Store.SetAsync(b, [2]);
        await Store.SetAsync(a, [3, 3, 3]);

        Assert.Equal(new byte[] { 3, 3, 3 }, await Store.GetAsync(a));
        Assert.Equal(new byte[] { 2 }, await Store.GetAsync(b));
    }

    [SkippableFact]
    public async Task Delete_removes_only_that_key_and_is_idempotent()
    {
        var a = Key("a");
        var b = Key("b");
        await Store.SetAsync(a, [1]);
        await Store.SetAsync(b, [2]);

        await Store.DeleteAsync(a);
        await Store.DeleteAsync(a);
        await Store.DeleteAsync(Key("never-set"));

        Assert.Null(await Store.GetAsync(a));
        Assert.Equal(new byte[] { 2 }, await Store.GetAsync(b));
    }

    [SkippableFact]
    public async Task Invalid_keys_are_rejected()
    {
        await Assert.ThrowsAsync<ArgumentException>(() => Store.SetAsync("", [1]));
        await Assert.ThrowsAsync<ArgumentException>(() => Store.GetAsync(new string('k', 201)));
    }

    public void Dispose()
    {
        if (_store is not null)
        {
            foreach (var key in _usedKeys)
            {
                try { Task.Run(() => _store.DeleteAsync(key)).GetAwaiter().GetResult(); } catch (SecretStoreException) { }
            }
            (_store as IDisposable)?.Dispose();
        }
        Cleanup();
        GC.SuppressFinalize(this);
    }

    protected virtual void Cleanup() { }
}
