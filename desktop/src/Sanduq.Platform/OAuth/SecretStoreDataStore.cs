using System.Security.Cryptography;
using System.Text;
using Google.Apis.Json;
using Google.Apis.Util.Store;

namespace Sanduq.Platform.OAuth;

/// <summary>
/// <see cref="IDataStore"/> для <c>Google.Apis.Auth</c> поверх <see cref="ISecretStore"/>: OAuth-токены
/// (refresh-токен Google) лежат в хранилище секретов ОС, а не в файле <c>FileDataStore</c>
/// (ARCHITECTURE.md §2.2, SECURITY.md §4).
/// </summary>
/// <remarks>
/// <para>Почему в Platform: <see cref="ISecretStore"/> объявлен здесь, а Sync от Platform не зависит.
/// Классу нужен только <c>Google.Apis.Core</c> (интерфейс <see cref="IDataStore"/> и сериализатор), а
/// App и Cli оба пользуются им — в App/Cli пришлось бы дублировать.</para>
/// <para>Ключ секрета — <c>google-oauth/{тип}/{ключ}</c>; значение — JSON библиотеки
/// (<see cref="NewtonsoftJsonSerializer"/>), UTF-8. Для <see cref="ClearAsync"/> список ключей ведётся
/// в секрете <see cref="IndexKey"/> (имена ключей секретом не являются). Значения не логируются,
/// байтовые копии затираются.</para>
/// <para>Запасное хранилище (<c>VaultKeySecretStore</c>) работает только при открытом хранилище —
/// иначе вызовы бросают <see cref="SecretStoreLockedException"/>.</para>
/// </remarks>
public sealed class SecretStoreDataStore(ISecretStore secrets) : IDataStore
{
    public const string Prefix = "google-oauth/";
    public const string IndexKey = Prefix + "index";

    private readonly SemaphoreSlim _gate = new(1, 1);

    public async Task StoreAsync<T>(string key, T value)
    {
        var secretKey = SecretKeyFor<T>(key);
        var bytes = Encoding.UTF8.GetBytes(NewtonsoftJsonSerializer.Instance.Serialize(value));
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            await secrets.SetAsync(secretKey, bytes).ConfigureAwait(false);
            await UpdateIndexAsync(keys => keys.Add(secretKey)).ConfigureAwait(false);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(bytes);
            _gate.Release();
        }
    }

    public async Task DeleteAsync<T>(string key)
    {
        var secretKey = SecretKeyFor<T>(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            await secrets.DeleteAsync(secretKey).ConfigureAwait(false);
            await UpdateIndexAsync(keys => keys.Remove(secretKey)).ConfigureAwait(false);
        }
        finally { _gate.Release(); }
    }

    public async Task<T> GetAsync<T>(string key)
    {
        var secretKey = SecretKeyFor<T>(key);
        var bytes = await secrets.GetAsync(secretKey).ConfigureAwait(false);
        if (bytes is null) return default!;
        try { return NewtonsoftJsonSerializer.Instance.Deserialize<T>(Encoding.UTF8.GetString(bytes)); }
        // Испорченное значение = входа нет: библиотека запросит вход заново и перезапишет его.
        catch (Newtonsoft.Json.JsonException) { return default!; }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }

    public async Task ClearAsync()
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            foreach (var secretKey in await ReadIndexAsync().ConfigureAwait(false))
                await secrets.DeleteAsync(secretKey).ConfigureAwait(false);
            await secrets.DeleteAsync(IndexKey).ConfigureAwait(false);
        }
        finally { _gate.Release(); }
    }

    /// <summary>Ключ в <see cref="ISecretStore"/> для пары (тип, ключ библиотеки).</summary>
    public static string SecretKeyFor<T>(string key)
    {
        ArgumentException.ThrowIfNullOrEmpty(key);
        return $"{Prefix}{typeof(T).FullName}/{key}";
    }

    private async Task<SortedSet<string>> ReadIndexAsync()
    {
        var bytes = await secrets.GetAsync(IndexKey).ConfigureAwait(false);
        var keys = new SortedSet<string>(StringComparer.Ordinal);
        if (bytes is null) return keys;
        foreach (var line in Encoding.UTF8.GetString(bytes).Split('\n', StringSplitOptions.RemoveEmptyEntries))
            if (line.StartsWith(Prefix, StringComparison.Ordinal) && line != IndexKey) keys.Add(line);
        return keys;
    }

    private async Task UpdateIndexAsync(Func<SortedSet<string>, bool> change)
    {
        var keys = await ReadIndexAsync().ConfigureAwait(false);
        if (!change(keys)) return;
        if (keys.Count == 0) await secrets.DeleteAsync(IndexKey).ConfigureAwait(false);
        else await secrets.SetAsync(IndexKey, Encoding.UTF8.GetBytes(string.Join('\n', keys))).ConfigureAwait(false);
    }
}
