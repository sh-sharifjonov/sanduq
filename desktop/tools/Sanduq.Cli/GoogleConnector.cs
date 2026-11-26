using Google.Apis.Auth.OAuth2;
using Google.Apis.Auth.OAuth2.Responses;
using Google.Apis.Util.Store;
using Sanduq.Platform;
using Sanduq.Platform.OAuth;
using Sanduq.Sync;

namespace Sanduq.Cli;

/// <summary>Подключение к удалённому хранилищу (Google Drive в бою, фейк в тестах).</summary>
internal interface IRemoteConnector
{
    /// <summary>
    /// Хранилище токена доступно без открытого vault (хранилище секретов ОС). Если нет — токен шифруется
    /// vault key, и вход сохраняется только при открытом хранилище.
    /// </summary>
    bool TokenStoreIsOsBacked { get; }

    /// <summary>Проверить настройку (OAuth-клиент) до запросов пароля; иначе <see cref="OAuthConfigException"/>.</summary>
    void EnsureConfigured();

    /// <summary>Войти заново в браузере и сохранить токен.</summary>
    Task LoginAsync(CancellationToken ct);

    /// <summary>
    /// Хранилище по сохранённому входу. Нет входа: <paramref name="allowInteractive"/> — войти в браузере,
    /// иначе <c>null</c>.
    /// </summary>
    Task<IRemoteVaultStorage?> ConnectAsync(bool allowInteractive, CancellationToken ct);

    /// <summary>Сохранить токен, полученный, пока хранилище токенов было недоступно (после открытия vault).</summary>
    Task PersistPendingLoginAsync(CancellationToken ct);
}

/// <summary>
/// Google: <c>sanduq.oauth.json</c> рядом с exe, токен — <see cref="SecretStoreDataStore"/> поверх
/// <see cref="ISecretStore"/>. Если запасное хранилище секретов заблокировано (Linux без Secret Service,
/// vault ещё не создан/не открыт), вход идёт во временное хранилище в памяти и переносится в
/// <see cref="ISecretStore"/> вызовом <see cref="PersistPendingLoginAsync"/>.
/// </summary>
internal sealed class GoogleConnector(string clientSecretsPath, ISecretStore secrets) : IRemoteConnector, IDisposable
{
    private readonly SecretStoreDataStore _store = new(secrets);
    private MemoryDataStore? _pending;
    private readonly List<IDisposable> _owned = [];

    public bool TokenStoreIsOsBacked => secrets.IsOsBacked;

    public void EnsureConfigured() => GoogleAuth.LoadClientSecrets(clientSecretsPath);

    public async Task LoginAsync(CancellationToken ct)
    {
        var clientSecrets = GoogleAuth.LoadClientSecrets(clientSecretsPath);
        await _store.DeleteAsync<TokenResponse>(GoogleAuth.UserId);   // принудительно новый вход
        await GoogleAuth.AuthorizeInteractiveAsync(clientSecrets, _store, ct);
    }

    public async Task<IRemoteVaultStorage?> ConnectAsync(bool allowInteractive, CancellationToken ct)
    {
        var clientSecrets = GoogleAuth.LoadClientSecrets(clientSecretsPath);
        IDataStore store = _store;
        UserCredential? credential;
        try { credential = await GoogleAuth.LoadAsync(clientSecrets, _store, ct); }
        catch (SecretStoreLockedException)
        {
            credential = null;
            store = _pending ??= new MemoryDataStore();
        }
        if (credential is null)
        {
            if (!allowInteractive) return null;
            credential = await GoogleAuth.AuthorizeInteractiveAsync(clientSecrets, store, ct);
        }
        var remote = new GoogleDriveRemote(credential);
        _owned.Add(remote);
        return remote;
    }

    public async Task PersistPendingLoginAsync(CancellationToken ct)
    {
        var token = _pending is null ? null : await _pending.GetAsync<TokenResponse>(GoogleAuth.UserId);
        if (token is not null) await _store.StoreAsync(GoogleAuth.UserId, token);
    }

    public void Dispose()
    {
        foreach (var d in _owned) d.Dispose();
    }

    /// <summary>Токен только на время процесса.</summary>
    private sealed class MemoryDataStore : IDataStore
    {
        private readonly Dictionary<string, object?> _values = new(StringComparer.Ordinal);

        private static string Key<T>(string key) => typeof(T).FullName + "/" + key;

        public Task StoreAsync<T>(string key, T value) { _values[Key<T>(key)] = value; return Task.CompletedTask; }
        public Task DeleteAsync<T>(string key) { _values.Remove(Key<T>(key)); return Task.CompletedTask; }
        public Task<T> GetAsync<T>(string key) =>
            Task.FromResult(_values.TryGetValue(Key<T>(key), out var v) && v is T t ? t : default!);
        public Task ClearAsync() { _values.Clear(); return Task.CompletedTask; }
    }
}
