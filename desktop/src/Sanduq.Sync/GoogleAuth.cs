using System.Text.Json;
using Google.Apis.Auth.OAuth2;
using Google.Apis.Auth.OAuth2.Flows;
using Google.Apis.Util.Store;

namespace Sanduq.Sync;

/// <summary>Нет или испорчен <c>sanduq.oauth.json</c> (GOOGLE_SETUP.md §4). Сообщение — для пользователя.</summary>
public sealed class OAuthConfigException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Вход в Google на Desktop (ARCHITECTURE.md §2, «OAuth на Desktop»): клиент «Desktop app» из
/// <c>sanduq.oauth.json</c>, <see cref="GoogleWebAuthorizationBroker"/> с loopback redirect и PKCE,
/// scope только <see cref="GoogleDriveRemote.Scope"/>. Refresh-токен хранит переданный
/// <see cref="IDataStore"/> (на Desktop — <c>SecretStoreDataStore</c> поверх <c>ISecretStore</c>).
/// </summary>
public static class GoogleAuth
{
    public const string ClientSecretsFileName = "sanduq.oauth.json";
    /// <summary>Ключ пользователя в <see cref="IDataStore"/> (аккаунт один).</summary>
    public const string UserId = "user";

    public static IReadOnlyList<string> Scopes { get; } = [GoogleDriveRemote.Scope];

    /// <summary>
    /// Прочитать client ID/secret (формат файла, скачанного из Cloud Console: <c>{"installed": {…}}</c>).
    /// Нет файла или он не того формата — <see cref="OAuthConfigException"/> с подсказкой.
    /// </summary>
    public static ClientSecrets LoadClientSecrets(string path)
    {
        string text;
        try { text = File.ReadAllText(path); }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            throw new OAuthConfigException(
                $"OAuth client file not found: {path}. Create a \"Desktop app\" OAuth client and save its JSON " +
                $"as {ClientSecretsFileName} next to the program — see docs/GOOGLE_SETUP.md.", e);
        }
        try
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.ValueKind == JsonValueKind.Object
                && doc.RootElement.TryGetProperty("installed", out var installed)
                && installed.ValueKind == JsonValueKind.Object
                && installed.TryGetProperty("client_id", out var id) && id.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(id.GetString())
                && !id.GetString()!.StartsWith('…'))
            {
                var secret = installed.TryGetProperty("client_secret", out var s) && s.ValueKind == JsonValueKind.String
                    ? s.GetString() : null;
                return new ClientSecrets { ClientId = id.GetString(), ClientSecret = secret };
            }
        }
        catch (JsonException e)
        {
            throw new OAuthConfigException($"{path} is not valid JSON — see docs/GOOGLE_SETUP.md.", e);
        }
        throw new OAuthConfigException(
            $"{path} must contain an \"installed\" (Desktop app) client with client_id — see docs/GOOGLE_SETUP.md.");
    }

    /// <summary>
    /// Интерактивный вход: системный браузер, loopback <c>http://127.0.0.1:&lt;порт&gt;</c>, PKCE.
    /// Если в <paramref name="store"/> уже есть токен — браузер не открывается.
    /// </summary>
    public static Task<UserCredential> AuthorizeInteractiveAsync(ClientSecrets secrets, IDataStore store, CancellationToken ct) =>
        GoogleWebAuthorizationBroker.AuthorizeAsync(
            new GoogleAuthorizationCodeFlow.Initializer { ClientSecrets = secrets },
            Scopes, UserId, usePkce: true, ct, store, new LocalServerCodeReceiver());

    /// <summary>Сохранённый вход без браузера; <c>null</c> — входа не было (или он удалён).</summary>
    public static async Task<UserCredential?> LoadAsync(ClientSecrets secrets, IDataStore store, CancellationToken ct)
    {
        var flow = CreateFlow(secrets, store);
        var token = await flow.LoadTokenAsync(UserId, ct);
        if (token is null) { flow.Dispose(); return null; }
        return new UserCredential(flow, UserId, token);
    }

    /// <summary>Выйти: удалить токен из хранилища (отзыв на стороне Google не делается).</summary>
    public static async Task SignOutAsync(ClientSecrets secrets, IDataStore store, CancellationToken ct)
    {
        using var flow = CreateFlow(secrets, store);
        await flow.DeleteTokenAsync(UserId, ct);
    }

    private static GoogleAuthorizationCodeFlow CreateFlow(ClientSecrets secrets, IDataStore store) =>
        new(new GoogleAuthorizationCodeFlow.Initializer { ClientSecrets = secrets, Scopes = Scopes, DataStore = store });
}
