using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Sanduq.App.ViewModels;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>Регистрация синхронизации и входа в Google (вызывается из <see cref="AppServices.AddSanduqApp"/>).</summary>
public static class SyncServiceRegistration
{
    public static IServiceCollection AddSanduqSync(this IServiceCollection services)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<IUiDispatcher, AvaloniaUiDispatcher>();
        services.TryAddSingleton<IGoogleAccount>(sp =>
            new GoogleAccount(GoogleAccount.DefaultClientSecretsPath, sp.GetRequiredService<ISecretStore>()));
        // Один движок на приложение: он владеет sync-state.json и счётчиком локальных сохранений.
        services.AddSingleton(sp => new SyncEngine(
            new AccountRemoteStorage(sp.GetRequiredService<IGoogleAccount>()),
            sp.GetRequiredService<ILocalVaultStore>(),
            sp.GetRequiredService<TimeProvider>()));
        services.AddSingleton<ISyncService, SyncService>();

        services.AddTransient<StatusBarViewModel>();
        services.AddTransient<OpenRemoteViewModel>();
        return services;
    }
}
