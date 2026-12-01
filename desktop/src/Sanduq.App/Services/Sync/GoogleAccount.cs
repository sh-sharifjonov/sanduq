using Google.Apis.Auth.OAuth2;
using Google.Apis.Auth.OAuth2.Responses;
using Google.Apis.Util.Store;
using Sanduq.Platform;
using Sanduq.Platform.OAuth;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>Аккаунт Google приложения: вход и подключение к Drive (<see cref="IRemoteVaultStorage"/>).</summary>
/// <remarks>Методы вызываются с UI-потока.</remarks>
public interface IGoogleAccount
{
    /// <summary>Подключённое хранилище Drive; <c>null</c> — вход не выполнен (или ещё не загружен).</summary>
    IRemoteVaultStorage? Remote { get; }

    /// <summary>Адрес вошедшего аккаунта (строка статуса); <c>null</c> — нет входа или ещё не получен.</summary>
    string? Email { get; }

    /// <summary>Проверить OAuth-клиент до открытия браузера; иначе <see cref="OAuthConfigException"/>.</summary>
    void EnsureConfigured();

    /// <summary>Подключиться по сохранённому входу, без браузера. <c>false</c> — входа нет или клиент не настроен.</summary>
    Task<bool> TryConnectAsync(CancellationToken ct);

    /// <summary>Войти заново в системном браузере (loopback + PKCE) и сохранить токен.</summary>
    Task SignInAsync(CancellationToken ct);

    /// <summary>
    /// Перенести в <see cref="ISecretStore"/> токен, полученный, пока хранилище секретов было заблокировано
    /// (запасное хранилище на Linux без Secret Service доступно только при открытом vault).
    /// </summary>
    Task PersistPendingLoginAsync(CancellationToken ct);

    /// <summary>
    /// Выйти: удалить сохранённый токен из <see cref="ISecretStore"/> (тот же ключ, что пишет
    /// <see cref="SecretStoreDataStore"/> для <see cref="GoogleAuth.UserId"/>), временный вход в памяти и текущее
    /// подключение (<see cref="Remote"/> → <c>null</c>). Отзыв на стороне Google не делается (как
    /// <see cref="GoogleAuth.SignOutAsync"/>). Ошибка хранилища секретов — <see cref="SecretStoreException"/>;
    /// вход в памяти забывается и тогда.
    /// </summary>
    Task SignOutAsync(CancellationToken ct);
}

/// <summary>
/// Google так же, как в <c>Sanduq.Cli</c> (<c>GoogleConnector</c>): <c>sanduq.oauth.json</c> рядом с exe,
/// <see cref="GoogleAuth"/> (системный браузер, loopback, PKCE, scope только <c>drive.appdata</c>), токен —
/// <see cref="SecretStoreDataStore"/> поверх <see cref="ISecretStore"/>. Если запасное хранилище секретов
/// заблокировано (vault ещё не открыт), вход идёт во временное хранилище в памяти и переносится вызовом
/// <see cref="PersistPendingLoginAsync"/> после разблокировки. Токены не логируются.
/// </summary>
public sealed class GoogleAccount(string clientSecretsPath, ISecretStore secrets) : IGoogleAccount, IDisposable
{
    private readonly SecretStoreDataStore _store = new(secrets);
    private MemoryDataStore? _pending;
    private GoogleDriveRemote? _remote;
    private string? _email;

    /// <summary><c>sanduq.oauth.json</c> рядом с исполняемым файлом (GOOGLE_SETUP.md §4).</summary>
    public static string DefaultClientSecretsPath =>
        Path.Combine(AppContext.BaseDirectory, GoogleAuth.ClientSecretsFileName);

    public IRemoteVaultStorage? Remote => _remote;

    public string? Email => _email;

    public void EnsureConfigured() => GoogleAuth.LoadClientSecrets(clientSecretsPath);

    public async Task<bool> TryConnectAsync(CancellationToken ct)
    {
        if (_remote is not null)
        {
            await LoadEmailAsync(ct);   // не получен при подключении (офлайн) — повтор перед следующим синком
            return true;
        }
        ClientSecrets clientSecrets;
        try { clientSecrets = GoogleAuth.LoadClientSecrets(clientSecretsPath); }
        catch (OAuthConfigException) { return false; }

        UserCredential? credential;
        try { credential = await GoogleAuth.LoadAsync(clientSecrets, _store, ct); }
        catch (SecretStoreLockedException)
        {
            credential = _pending is null ? null : await GoogleAuth.LoadAsync(clientSecrets, _pending, ct);
        }
        if (credential is null) return false;
        SetRemote(new GoogleDriveRemote(credential));
        await LoadEmailAsync(ct);
        return true;
    }

    public async Task SignInAsync(CancellationToken ct)
    {
        var clientSecrets = GoogleAuth.LoadClientSecrets(clientSecretsPath);
        IDataStore store = _store;
        // Принудительно новый вход: прежний токен (отозванный, другой аккаунт) удаляется.
        try { await _store.DeleteAsync<TokenResponse>(GoogleAuth.UserId); }
        catch (SecretStoreLockedException) { store = _pending = new MemoryDataStore(); }
        var credential = await GoogleAuth.AuthorizeInteractiveAsync(clientSecrets, store, ct);
        SetRemote(new GoogleDriveRemote(credential));
        await LoadEmailAsync(ct);
    }

    public async Task PersistPendingLoginAsync(CancellationToken ct)
    {
        if (_pending is null) return;
        var token = await _pending.GetAsync<TokenResponse>(GoogleAuth.UserId);
        if (token is null) return;
        try
        {
            await _store.StoreAsync(GoogleAuth.UserId, token);
            _pending = null;
        }
        catch (SecretStoreLockedException) { }   // vault снова заблокирован — перенесём при следующей разблокировке
    }

    public async Task SignOutAsync(CancellationToken ct)
    {
        // Сначала — память: даже если хранилище секретов откажет, этот процесс больше не ходит в Drive.
        _pending = null;
        _remote?.Dispose();
        _remote = null;
        _email = null;
        ct.ThrowIfCancellationRequested();
        await _store.DeleteAsync<TokenResponse>(GoogleAuth.UserId);
    }

    public void Dispose() => _remote?.Dispose();

    private void SetRemote(GoogleDriveRemote remote)
    {
        _remote?.Dispose();
        _remote = remote;
        _email = null;
    }

    /// <summary>Адрес — только для показа: ошибка сети не мешает входу и синку.</summary>
    private async Task LoadEmailAsync(CancellationToken ct)
    {
        if (_email is not null || _remote is null) return;
        try { _email = await _remote.GetAccountEmailAsync(ct); }
        catch (RemoteStorageException) { }
    }

    /// <summary>Токен только на время процесса (как в <c>Sanduq.Cli</c>).</summary>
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

/// <summary>
/// <see cref="IRemoteVaultStorage"/> для единственного <see cref="SyncEngine"/> приложения: передаёт вызовы
/// текущему <see cref="IGoogleAccount.Remote"/>. Входа нет — <see cref="RemoteErrorKind.Unauthorized"/>
/// (итог синка <see cref="SyncStatus.AuthRequired"/>), локальные сохранения движка работают и без входа.
/// </summary>
internal sealed class AccountRemoteStorage(IGoogleAccount account) : IRemoteVaultStorage
{
    private IRemoteVaultStorage Current =>
        account.Remote ?? throw new RemoteStorageException(RemoteErrorKind.Unauthorized, "Not signed in to Google.");

    public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct) => Current.GetInfoAsync(ct);
    public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct) => Current.DownloadAsync(ct);
    public Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct) =>
        Current.UploadAsync(json, existing, ct);
    public Task<string?> GetAccountEmailAsync(CancellationToken ct) => Current.GetAccountEmailAsync(ct);
    public Task<IReadOnlyList<RemoteFileInfo>> ListDuplicatesAsync(CancellationToken ct) => Current.ListDuplicatesAsync(ct);
    public Task<string> DownloadDuplicateAsync(string fileId, CancellationToken ct) => Current.DownloadDuplicateAsync(fileId, ct);
    public Task DeleteDuplicateAsync(string fileId, CancellationToken ct) => Current.DeleteDuplicateAsync(fileId, ct);
}
