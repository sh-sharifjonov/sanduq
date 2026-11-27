using Sanduq.App.Resources;
using Sanduq.App.ViewModels;
using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>Welcome → «Войти через Google» → открыть хранилище из Drive (SYNC.md, таблица первого запуска).</summary>
public sealed class GoogleSignInViewModelTests
{
    private static void SeedDrive(TestApp app, string password = TestApp.GoodPassword, string title = "from drive")
    {
        using var vault = Vault.Create(password, TestApp.FastKdf);
        vault.Data.Add(new Core.Model.VaultEntry { Title = title });
        app.Account.Drive.WriteExternally(vault.Save());
    }

    [Fact]
    public async Task Welcome_WithoutOAuthFile_ShowsSetupHint_AndDoesNotOpenBrowser()
    {
        using var app = new TestApp();
        app.Account.Configured = false;
        var vm = app.Show<WelcomeViewModel>();

        await vm.SignInWithGoogleCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorOAuthNotConfigured, vm.InfoMessage);
        Assert.Contains("sanduq.oauth.json", vm.InfoMessage);
        Assert.Equal(0, app.Account.SignInCalls);
        Assert.Same(vm, app.Navigation.Current);
    }

    [Fact]
    public async Task Welcome_SignIn_EmptyDrive_SuggestsCreate()
    {
        using var app = new TestApp();
        var vm = app.Show<WelcomeViewModel>();

        await vm.SignInWithGoogleCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.WelcomeNoRemoteVault, vm.InfoMessage);
        Assert.Same(vm, app.Navigation.Current);
        Assert.False(vm.IsSigningIn);
        Assert.True(vm.CreateVaultCommand.CanExecute(null));
    }

    [Fact]
    public async Task Welcome_SignIn_VaultInDrive_OpensPasswordScreen()
    {
        using var app = new TestApp();
        SeedDrive(app);
        var vm = app.Show<WelcomeViewModel>();

        await vm.SignInWithGoogleCommand.ExecuteAsync(null);

        Assert.IsType<OpenRemoteViewModel>(app.Navigation.Current);
    }

    [Fact]
    public async Task Welcome_SignIn_Offline_ShowsError()
    {
        using var app = new TestApp();
        app.Account.Drive.FailNext["info"] = new HttpRequestException("no network");
        var vm = app.Show<WelcomeViewModel>();

        await vm.SignInWithGoogleCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorOffline, vm.InfoMessage);
    }

    [Fact]
    public async Task Welcome_SignIn_Cancelled_ShowsMessage()
    {
        using var app = new TestApp();
        app.Account.SignInError = new OperationCanceledException();
        var vm = app.Show<WelcomeViewModel>();

        await vm.SignInWithGoogleCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorSignInCancelled, vm.InfoMessage);
        Assert.False(vm.IsSigningIn);
    }

    [Fact]
    public async Task OpenRemote_RightPassword_SavesLocally_AndOpensVault()
    {
        using var app = new TestApp();
        SeedDrive(app);
        app.Account.SignedIn = true;
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = TestApp.GoodPassword;
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Null(vm.ErrorMessage);
        Assert.Equal("", vm.Password);
        Assert.True(app.Session.IsUnlocked);
        Assert.Equal("from drive", Assert.Single(app.Session.Current!.Data.Entries).Title);
        Assert.IsType<VaultPlaceholderViewModel>(app.Navigation.Current);
        Assert.Equal(app.Account.Drive.Json, await app.Store.ReadVaultAsync(CancellationToken.None));
        var state = await app.Store.ReadStateAsync(CancellationToken.None);
        Assert.Equal(app.Account.Drive.FileId, state.RemoteFileId);
        Assert.False(state.Dirty);
        Assert.Equal(0, app.Account.Drive.UploadCalls);
    }

    [Fact]
    public async Task OpenRemote_WrongPassword_ShowsError_WritesNothing()
    {
        using var app = new TestApp();
        SeedDrive(app);
        app.Account.SignedIn = true;
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = "wrong password for sure";
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorWrongPassword, vm.ErrorMessage);
        Assert.Equal("", vm.Password);
        Assert.False(app.Session.IsUnlocked);
        Assert.Null(await app.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task OpenRemote_NeverOverwritesLocalVault()
    {
        using var app = new TestApp();
        SeedDrive(app);
        app.Account.SignedIn = true;
        await app.SeedVaultAsync();
        var local = await app.Store.ReadVaultAsync(CancellationToken.None);
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = TestApp.GoodPassword;
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorLocalVaultExists, vm.ErrorMessage);
        Assert.Equal(local, await app.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task OpenRemote_FileGone_ShowsError()
    {
        using var app = new TestApp();
        app.Account.SignedIn = true;
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = TestApp.GoodPassword;
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorRemoteVaultGone, vm.ErrorMessage);
    }

    [Theory]
    [InlineData(RemoteErrorKind.Transient, nameof(SyncStrings.ErrorOffline))]
    [InlineData(RemoteErrorKind.Unauthorized, nameof(SyncStrings.StatusAuthRequired))]
    [InlineData(RemoteErrorKind.Forbidden, nameof(SyncStrings.ErrorAccessRevoked))]
    public async Task OpenRemote_DriveErrors_AreShown(RemoteErrorKind kind, string resource)
    {
        using var app = new TestApp();
        SeedDrive(app);
        app.Account.SignedIn = true;
        app.Account.Drive.FailNext["info"] = new RemoteStorageException(kind, "test");
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = TestApp.GoodPassword;
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ResourceManager.GetString(resource, SyncStrings.Culture), vm.ErrorMessage);
    }

    [Fact]
    public async Task OpenRemote_UnreadableFile_ShowsError()
    {
        using var app = new TestApp();
        app.Account.Drive.WriteExternally("""{"format":"sanduq","version":99}""");
        app.Account.SignedIn = true;
        var vm = app.Show<OpenRemoteViewModel>();

        vm.Password = TestApp.GoodPassword;
        await vm.OpenCommand.ExecuteAsync(null);

        Assert.Equal(SyncStrings.ErrorRemoteUnreadable, vm.ErrorMessage);
    }
}
