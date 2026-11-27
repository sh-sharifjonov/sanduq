using Sanduq.App.Services;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Tests;

public sealed class MainWindowViewModelTests
{
    [Fact]
    public async Task NoLocalVault_StartsOnWelcome()
    {
        using var app = new TestApp();
        var vm = app.Get<MainWindowViewModel>();

        await vm.StartAsync();

        Assert.IsType<WelcomeViewModel>(vm.Current);
    }

    [Fact]
    public async Task LocalVault_StartsOnUnlock()
    {
        using var app = new TestApp();
        await app.SeedVaultAsync();
        var vm = app.Get<MainWindowViewModel>();

        await vm.StartAsync();

        Assert.IsType<UnlockViewModel>(vm.Current);
    }

    [Fact]
    public async Task Current_FollowsNavigation()
    {
        using var app = new TestApp();
        var vm = app.Get<MainWindowViewModel>();
        await vm.StartAsync();
        var changed = new List<string?>();
        vm.PropertyChanged += (_, e) => changed.Add(e.PropertyName);

        ((WelcomeViewModel)vm.Current!).CreateVaultCommand.Execute(null);

        Assert.IsType<CreateVaultViewModel>(vm.Current);
        Assert.Contains(nameof(MainWindowViewModel.Current), changed);
    }

    [Fact]
    public void GoogleSignIn_IsStub_WithMessage()
    {
        using var app = new TestApp();
        var vm = app.Show<WelcomeViewModel>();

        vm.SignInWithGoogleCommand.Execute(null);

        Assert.False(string.IsNullOrEmpty(vm.InfoMessage));
        Assert.Same(vm, app.Navigation.Current);
    }

    [Fact]
    public void Session_OpenReplacesAndLocksPrevious()
    {
        var session = new VaultSession();
        var first = Core.Vault.Create(TestApp.GoodPassword, TestApp.FastKdf);
        var second = Core.Vault.Create(TestApp.GoodPassword, TestApp.FastKdf);

        session.Open(first);
        session.Open(second);

        Assert.True(first.IsLocked);
        Assert.Same(second, session.Current);
        session.Dispose();
        Assert.True(second.IsLocked);
        Assert.Null(session.Current);
    }
}
