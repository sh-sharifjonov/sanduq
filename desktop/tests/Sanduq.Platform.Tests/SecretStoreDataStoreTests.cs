using System.Text;
using Google.Apis.Auth.OAuth2.Responses;
using Sanduq.Platform.OAuth;

namespace Sanduq.Platform.Tests;

/// <summary>ISecretStore в памяти; хранит копии и запоминает, что было записано.</summary>
internal sealed class MemorySecretStore : ISecretStore
{
    public Dictionary<string, byte[]> Values { get; } = new(StringComparer.Ordinal);
    public bool Locked { get; set; }
    public bool IsOsBacked => true;

    public Task SetAsync(string key, byte[] secret)
    {
        ThrowIfLocked();
        Values[key] = (byte[])secret.Clone();
        return Task.CompletedTask;
    }

    public Task<byte[]?> GetAsync(string key)
    {
        ThrowIfLocked();
        return Task.FromResult(Values.TryGetValue(key, out var v) ? (byte[]?)v.Clone() : null);
    }

    public Task DeleteAsync(string key)
    {
        ThrowIfLocked();
        Values.Remove(key);
        return Task.CompletedTask;
    }

    private void ThrowIfLocked()
    {
        if (Locked) throw new SecretStoreLockedException();
    }
}

public sealed class SecretStoreDataStoreTests
{
    private readonly MemorySecretStore _secrets = new();
    private readonly SecretStoreDataStore _store;

    public SecretStoreDataStoreTests() => _store = new SecretStoreDataStore(_secrets);

    private static TokenResponse Token(string refresh) => new()
    {
        AccessToken = "access-" + refresh, RefreshToken = refresh, TokenType = "Bearer",
        ExpiresInSeconds = 3599, Scope = "https://www.googleapis.com/auth/drive.appdata",
        IssuedUtc = new DateTime(2026, 11, 26, 9, 0, 0, DateTimeKind.Utc),
    };

    [Fact]
    public async Task Missing_token_is_null()
    {
        Assert.Null(await _store.GetAsync<TokenResponse>("user"));
    }

    [Fact]
    public async Task Token_round_trips_through_secret_store()
    {
        await _store.StoreAsync("user", Token("r1"));
        var loaded = await _store.GetAsync<TokenResponse>("user");
        Assert.Equal("r1", loaded.RefreshToken);
        Assert.Equal("access-r1", loaded.AccessToken);
        Assert.Equal(3599, loaded.ExpiresInSeconds);
        Assert.Equal(Token("r1").IssuedUtc, loaded.IssuedUtc);
        Assert.Contains(SecretStoreDataStore.SecretKeyFor<TokenResponse>("user"), _secrets.Values.Keys);
    }

    [Fact]
    public async Task Store_replaces_and_keys_and_types_are_independent()
    {
        await _store.StoreAsync("user", Token("old"));
        await _store.StoreAsync("other", Token("x"));
        await _store.StoreAsync("user", "not a token");
        await _store.StoreAsync("user", Token("new"));

        Assert.Equal("new", (await _store.GetAsync<TokenResponse>("user")).RefreshToken);
        Assert.Equal("x", (await _store.GetAsync<TokenResponse>("other")).RefreshToken);
        Assert.Equal("not a token", await _store.GetAsync<string>("user"));
    }

    [Fact]
    public async Task Delete_removes_only_that_entry()
    {
        await _store.StoreAsync("user", Token("a"));
        await _store.StoreAsync("other", Token("b"));
        await _store.DeleteAsync<TokenResponse>("user");
        await _store.DeleteAsync<TokenResponse>("user");   // повторно — не ошибка

        Assert.Null(await _store.GetAsync<TokenResponse>("user"));
        Assert.NotNull(await _store.GetAsync<TokenResponse>("other"));
    }

    [Fact]
    public async Task Clear_removes_everything_including_index()
    {
        await _store.StoreAsync("user", Token("a"));
        await _store.StoreAsync("other", Token("b"));
        await _store.ClearAsync();

        Assert.Empty(_secrets.Values);
        Assert.Null(await _store.GetAsync<TokenResponse>("user"));
    }

    [Fact]
    public async Task Clear_survives_new_instance()
    {
        await _store.StoreAsync("user", Token("a"));
        await new SecretStoreDataStore(_secrets).ClearAsync();
        Assert.Empty(_secrets.Values);
    }

    [Fact]
    public async Task Corrupted_value_reads_as_missing()
    {
        _secrets.Values[SecretStoreDataStore.SecretKeyFor<TokenResponse>("user")] = Encoding.UTF8.GetBytes("{not json");
        Assert.Null(await _store.GetAsync<TokenResponse>("user"));
    }

    [Fact]
    public async Task Locked_fallback_store_propagates_locked_exception()
    {
        _secrets.Locked = true;
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => _store.GetAsync<TokenResponse>("user"));
        await Assert.ThrowsAsync<SecretStoreLockedException>(() => _store.StoreAsync("user", Token("a")));
    }

    [Fact]
    public void Secret_keys_fit_secret_store_limit()
    {
        var key = SecretStoreDataStore.SecretKeyFor<TokenResponse>("user");
        Assert.StartsWith(SecretStoreDataStore.Prefix, key);
        Assert.InRange(key.Length, 1, 200);
    }
}
