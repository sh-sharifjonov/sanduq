using Google.Apis.Auth.OAuth2.Responses;
using Sanduq.App.Services;
using Sanduq.Platform.OAuth;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary><see cref="GoogleAccount"/> без сети и без браузера.</summary>
public sealed class GoogleAccountTests
{
    [Fact]
    public async Task SignOut_DeletesGoogleTokenOnly_AndForgetsConnection()
    {
        var secrets = new InMemorySecretStore();
        var store = new SecretStoreDataStore(secrets);
        await store.StoreAsync(GoogleAuth.UserId, new TokenResponse { RefreshToken = "test-refresh" });
        await secrets.SetAsync("unrelated", [1, 2, 3]);
        using var account = new GoogleAccount(Path.Combine(Path.GetTempPath(), "missing-" + Guid.NewGuid().ToString("N") + ".json"), secrets);

        await account.SignOutAsync(CancellationToken.None);

        Assert.Null(await store.GetAsync<TokenResponse>(GoogleAuth.UserId));
        Assert.Equal(["unrelated"], secrets.Keys);   // и индекс SecretStoreDataStore убран
        Assert.Null(account.Remote);
        Assert.False(await account.TryConnectAsync(CancellationToken.None));
    }
}
