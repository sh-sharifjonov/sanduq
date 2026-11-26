using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Tests;

public sealed class UnlockViewModelTests
{
    [Fact]
    public async Task WrongPassword_ShowsGenericError_AndStaysLocked()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var vm = app.Show<UnlockViewModel>();
        vm.Password = "definitely not it";

        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorWrongPassword, vm.ErrorMessage);
        Assert.Equal("", vm.Password);
        Assert.False(app.Session.IsUnlocked);
        Assert.Same(vm, app.Navigation.Current);
        Assert.False(vm.IsBusy);
    }

    [Fact]
    public async Task CorrectPassword_UnlocksAndNavigates()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var vm = app.Show<UnlockViewModel>();
        vm.Password = TestApp.GoodPassword;

        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Null(vm.ErrorMessage);
        Assert.True(app.Session.IsUnlocked);
        Assert.IsType<VaultPlaceholderViewModel>(app.Navigation.Current);
        Assert.Equal("", vm.Password);
    }

    [Fact]
    public async Task ErrorIsClearedOnNextAttempt()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var vm = app.Show<UnlockViewModel>();
        vm.Password = "wrong wrong wrong";
        await vm.UnlockCommand.ExecuteAsync(null);
        Assert.NotNull(vm.ErrorMessage);

        vm.Password = TestApp.GoodPassword;
        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Null(vm.ErrorMessage);
        Assert.True(app.Session.IsUnlocked);
    }

    [Fact]
    public async Task CorruptedFile_ShowsUnreadableError()
    {
        using var app = new TestApp();
        await app.Store.WriteVaultAsync("{ not a vault", CancellationToken.None);
        var vm = app.Show<UnlockViewModel>();
        vm.Password = TestApp.GoodPassword;

        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorVaultUnreadable, vm.ErrorMessage);
        Assert.False(app.Session.IsUnlocked);
    }

    [Fact]
    public async Task MissingFile_ShowsError()
    {
        using var app = new TestApp();
        var vm = app.Show<UnlockViewModel>();
        vm.Password = TestApp.GoodPassword;

        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Equal(Strings.ErrorVaultMissing, vm.ErrorMessage);
    }

    [Fact]
    public async Task EmptyPassword_DoesNothing()
    {
        GatedVaultFactory? gated = null;
        using var app = new TestApp(_ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        await app.SeedVaultAsync();
        var vm = app.Show<UnlockViewModel>();

        await vm.UnlockCommand.ExecuteAsync(null);

        Assert.Equal(0, gated!.Calls);
        Assert.Null(vm.ErrorMessage);
    }

    [Fact]
    public async Task RepeatedClickDuringArgon2_IsIgnored()
    {
        GatedVaultFactory? gated = null;
        using var app = new TestApp(_ => gated = new GatedVaultFactory(new CoreVaultFactory(new AppOptions { Kdf = TestApp.FastKdf })));
        await app.SeedVaultAsync();
        var vm = app.Show<UnlockViewModel>();
        vm.Password = TestApp.GoodPassword;

        var first = vm.UnlockCommand.ExecuteAsync(null);
        await gated!.WaitEnteredAsync();

        Assert.True(vm.IsBusy);
        Assert.False(vm.UnlockCommand.CanExecute(null));
        vm.UnlockCommand.Execute(null);   // второй клик / Enter

        gated.Release();
        await first;

        Assert.Equal(1, gated.Calls);
        Assert.True(app.Session.IsUnlocked);
        Assert.False(vm.IsBusy);
    }

    [Fact]
    public async Task LockFromPlaceholder_LocksAndReturnsToUnlock()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var unlock = app.Show<UnlockViewModel>();
        unlock.Password = TestApp.GoodPassword;
        await unlock.UnlockCommand.ExecuteAsync(null);
        var vault = app.Session.Current!;

        var placeholder = Assert.IsType<VaultPlaceholderViewModel>(app.Navigation.Current);
        placeholder.LockCommand.Execute(null);

        Assert.False(app.Session.IsUnlocked);
        Assert.True(vault.IsLocked);
        Assert.IsType<UnlockViewModel>(app.Navigation.Current);
    }
}
