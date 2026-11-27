using Google.Apis.Auth.OAuth2.Responses;
using Sanduq.Platform;
using Sanduq.Platform.OAuth;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>
/// Выход из Google: удалить сохранённый токен из <see cref="ISecretStore"/> — тот же ключ, что пишет
/// <see cref="SecretStoreDataStore"/> для <see cref="GoogleAuth.UserId"/> (<c>google-oauth/…TokenResponse/user</c>).
/// Отзыв на стороне Google не делается (как и в <see cref="GoogleAuth.SignOutAsync"/>).
/// </summary>
public sealed class GoogleSignOutService(ISecretStore secrets)
{
    /// <summary>Бросает <see cref="SecretStoreException"/> (например, запасное хранилище при закрытом vault).</summary>
    public Task SignOutAsync() => new SecretStoreDataStore(secrets).DeleteAsync<TokenResponse>(GoogleAuth.UserId);
}
