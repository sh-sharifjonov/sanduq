using System.Text.Json;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.Core;

namespace Sanduq.App.Tests;

public sealed class CreateVaultViewModelTests
{
    private static CreateVaultViewModel Fill(TestApp app, string password, string confirm, bool acknowledged = true)
    {
        var vm = app.Show<CreateVaultViewModel>();
        vm.Password = password;
        vm.ConfirmPassword = confirm;
        vm.Acknowledged = acknowledged;
        return vm;
    }

    [Fact]
    public async Task MismatchedPasswords_ShowError_AndWriteNothing()
    {
        using var app = new TestApp();
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword + "!");

        await vm.CreateCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorPasswordsMismatch, vm.ErrorMessage);
        Assert.Null(await app.Store.ReadVaultAsync(CancellationToken.None));
        Assert.Same(vm, app.Navigation.Current);
        Assert.False(app.Session.IsUnlocked);
    }

    [Fact]
    public async Task TooShortPassword_ShowsError()
    {
        using var app = new TestApp();
        var shortPassword = new string('x', PasswordStrength.MinLength - 1);
        var vm = Fill(app, shortPassword, shortPassword);

        await vm.CreateCommand.ExecuteAsync(null);

        Assert.NotNull(vm.ErrorMessage);
        Assert.Contains(PasswordStrength.MinLength.ToString(), vm.ErrorMessage);
        Assert.Null(await app.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task WithoutAcknowledgement_ShowsError()
    {
        using var app = new TestApp();
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword, acknowledged: false);

        await vm.CreateCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorAcknowledgeRequired, vm.ErrorMessage);
        Assert.Null(await app.Store.ReadVaultAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Success_WritesOpenableFile_UnlocksAndNavigates()
    {
        using var app = new TestApp();
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword);

        await vm.CreateCommand.ExecuteAsync(null);

        Assert.Null(vm.ErrorMessage);
        var json = await app.Store.ReadVaultAsync(CancellationToken.None);
        Assert.NotNull(json);
        using (Vault.Open(json!, TestApp.GoodPassword)) { }
        Assert.Throws<WrongPasswordException>(() => Vault.Open(json!, "another password 123"));

        var state = await app.Store.ReadStateAsync(CancellationToken.None);
        Assert.True(state.Dirty);
        Assert.Null(state.RemoteFileId);

        Assert.True(app.Session.IsUnlocked);
        Assert.IsType<VaultPlaceholderViewModel>(app.Navigation.Current);
        Assert.Equal("", vm.Password);
        Assert.Equal("", vm.ConfirmPassword);
        Assert.False(vm.IsBusy);
    }

    [Fact]
    public async Task Success_UsesInjectedKdfParams()
    {
        using var app = new TestApp();
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword);

        await vm.CreateCommand.ExecuteAsync(null);

        using var doc = JsonDocument.Parse((await app.Store.ReadVaultAsync(CancellationToken.None))!);
        var kdf = doc.RootElement.GetProperty("kdf");
        Assert.Equal(TestApp.FastKdf.Ops, kdf.GetProperty("ops").GetInt32());
        Assert.Equal(TestApp.FastKdf.Mem, kdf.GetProperty("mem").GetInt64());
    }

    [Fact]
    public void DefaultOptions_UseCoreKdfDefaults()
    {
        Assert.Equal(Core.Crypto.KdfParams.Default, new AppOptions().Kdf);
    }

    [Fact]
    public async Task ExistingVault_IsNeverOverwritten()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var before = await app.Store.ReadVaultAsync(CancellationToken.None);
        var vm = Fill(app, TestApp.GoodPassword + "2", TestApp.GoodPassword + "2");

        await vm.CreateCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorVaultAlreadyExists, vm.ErrorMessage);
        Assert.Equal(before, await app.Store.ReadVaultAsync(CancellationToken.None));
        Assert.False(app.Session.IsUnlocked);
    }

    [Fact]
    public async Task RepeatedClickDuringArgon2_IsIgnored()
    {
        GatedVaultFactory? gated = null;
        using var app = new TestApp(_ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword);

        var first = vm.CreateCommand.ExecuteAsync(null);
        await gated!.WaitEnteredAsync();
        Assert.True(vm.IsBusy);
        Assert.False(vm.CreateCommand.CanExecute(null));
        Assert.False(vm.BackCommand.CanExecute(null));
        vm.CreateCommand.Execute(null);

        gated.Release();
        await first;

        Assert.Equal(1, gated.Calls);
        Assert.False(vm.IsBusy);
        Assert.True(vm.CreateCommand.CanExecute(null));
    }

    [Fact]
    public void LeavingScreen_ClearsPasswords()
    {
        using var app = new TestApp();
        var vm = Fill(app, TestApp.GoodPassword, TestApp.GoodPassword);

        vm.BackCommand.Execute(null);

        Assert.IsType<WelcomeViewModel>(app.Navigation.Current);
        Assert.Equal("", vm.Password);
        Assert.Equal("", vm.ConfirmPassword);
    }

    [Fact]
    public void StrengthIndicator_FollowsPassword()
    {
        using var app = new TestApp();
        var vm = app.Show<CreateVaultViewModel>();
        Assert.Equal(0, vm.StrengthScore);
        Assert.Equal("", vm.StrengthText);

        vm.Password = "qwerty123456";
        Assert.True(vm.IsWeak);
        Assert.Equal(Strings.StrengthWeak, vm.StrengthText);

        vm.Password = "Tq7#vL2!mZ9@xR4$";
        Assert.True(vm.IsStrong);
        Assert.True(vm.Segment4);
        Assert.Equal(Strings.StrengthStrong, vm.StrengthText);
    }
}
