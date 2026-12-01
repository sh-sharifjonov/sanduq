using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Sanduq.App.Services.Clipboard;
using Sanduq.App.ViewModels;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>Регистрация сервисов (DI через <c>Microsoft.Extensions.Hosting</c>, ADR 0003).</summary>
public static class AppServices
{
    /// <summary>Хост приложения с платформенными сервисами текущей ОС.</summary>
    public static IHost BuildHost(string[] args)
    {
        var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings
        {
            Args = args,
            DisableDefaults = true,   // без appsettings/env-конфигурации и консольных логгеров по умолчанию
        });
        // SECURITY.md: никакой телеметрии; секреты не логируются. Провайдеров логирования пока нет вовсе.
        builder.Logging.ClearProviders();
        builder.Services.AddSanduqPlatform();
        builder.Services.AddSanduqApp();
        return builder.Build();
    }

    /// <summary>
    /// <see cref="PlatformServices"/> текущей ОС → <see cref="IAppPaths"/>, <see cref="ISecretStore"/> и
    /// <see cref="ILocalVaultStore"/> (<c>FileLocalVaultStore</c> в <see cref="IAppPaths.DataDir"/>).
    /// </summary>
    public static IServiceCollection AddSanduqPlatform(this IServiceCollection services)
    {
        // Сессия берётся лениво: VaultSession зависит от ILocalVaultStore, а тот — от PlatformServices.
        services.AddSingleton(sp => PlatformServices.Create(() => sp.GetRequiredService<IVaultSession>().Current));
        services.AddSingleton(sp => sp.GetRequiredService<PlatformServices>().Paths);
        services.AddSingleton(sp => sp.GetRequiredService<PlatformServices>().Files);
        services.AddSingleton(sp => sp.GetRequiredService<PlatformServices>().SecretStore);
        services.AddSingleton(sp => sp.GetRequiredService<PlatformServices>().SessionLockMonitor);
        services.AddSingleton(sp => sp.GetRequiredService<PlatformServices>().UrlLauncher);
        services.AddSingleton(sp => new AppShellInfo(sp.GetRequiredService<PlatformServices>().UsesNativeMenuBar));
        services.AddSingleton(sp => new KeyboardShortcuts(sp.GetRequiredService<PlatformServices>().CommandModifier));
        services.AddSingleton<ILocalVaultStore>(sp => CreateLocalStore(
            sp.GetRequiredService<IAppPaths>(), sp.GetRequiredService<PrivateFileSystem>()));
        return services;
    }

    /// <summary>Сервисы и ViewModel'и приложения. <see cref="AppOptions"/> можно зарегистрировать заранее (тесты).</summary>
    public static IServiceCollection AddSanduqApp(this IServiceCollection services)
    {
        if (!services.Any(d => d.ServiceType == typeof(AppOptions))) services.AddSingleton(new AppOptions());
        services.TryAddSingleton(new AppShellInfo(UsesNativeMenuBar: false));
        services.AddSingleton<IVaultSession>(sp => new VaultSession(sp.GetRequiredService<SyncEngine>()));
        services.AddSingleton<IVaultFactory, CoreVaultFactory>();
        services.AddSingleton<INavigationService, NavigationService>();
        services.TryAddSingleton<IDialogService>(sp => new AvaloniaDialogService(sp));
        // Порядок важен: настройки регистрируют IClipboardClearSettings раньше, чем буфер добавит свой
        // DefaultClipboardClearSettings через TryAdd, — у интерфейса одна регистрация.
        services.AddSanduqSettingsAndAutoLock();
        services.AddSanduqClipboard();   // безопасный буфер обмена + toast (Services/Clipboard)
        services.AddSanduqSync();        // SyncEngine, SyncService, вход в Google, строка статуса

        services.AddSingleton<MainWindowViewModel>();
        services.AddTransient<WelcomeViewModel>();
        services.AddTransient<CreateVaultViewModel>();
        services.AddTransient<UnlockViewModel>();
        services.AddTransient<VaultViewModel>();
        return services;
    }

    /// <summary>
    /// Настройки (<c>ConfigDir/settings.json</c>), тема, автоблокировка (таймер бездействия + монитор блокировки
    /// сессии + <c>Ctrl/Cmd+L</c>), экран настроек. Платформенные зависимости без <see cref="AddSanduqPlatform"/>
    /// (тесты) — честные заглушки через <c>TryAdd</c>.
    /// </summary>
    public static IServiceCollection AddSanduqSettingsAndAutoLock(this IServiceCollection services)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<ISessionLockMonitor, UnsupportedSessionLockMonitor>();
        services.TryAddSingleton(new KeyboardShortcuts(CommandModifierKey.Control));
        services.TryAddSingleton<IUiDispatcher, AvaloniaUiDispatcher>();
        services.TryAddSingleton<IThemeService, AvaloniaThemeService>();
        services.TryAddSingleton<IFileSaveDialog, AvaloniaFileSaveDialog>();
        services.AddSingleton(sp => JsonSettingsService.ForPaths(
            sp.GetRequiredService<IAppPaths>(), sp.GetRequiredService<PrivateFileSystem>()));
        services.AddSingleton<ISettingsService>(sp => sp.GetRequiredService<JsonSettingsService>());
        // TryAdd: заранее зарегистрированная реализация (тесты) остаётся единственной.
        services.TryAddSingleton<IClipboardClearSettings>(sp => sp.GetRequiredService<ISettingsService>());
        services.AddSingleton<AutoLockService>();
        services.AddSingleton<IVaultLocker>(sp => sp.GetRequiredService<AutoLockService>());
        services.AddSingleton<IIdleCountdown>(sp => sp.GetRequiredService<AutoLockService>());
        services.AddTransient<SettingsViewModel>();
        return services;
    }

    /// <summary>
    /// Локальная копия в <paramref name="paths"/>.DataDir. На Unix новые файлы сразу <c>0600</c>
    /// (режим выбирает <see cref="PlatformServices"/>, здесь ОС не проверяется).
    /// </summary>
    public static FileLocalVaultStore CreateLocalStore(IAppPaths paths, PrivateFileSystem files)
    {
        Action<string>? protect = null;
#pragma warning disable CA1416 // UsesUnixModes == true только не на Windows
        if (files.UsesUnixModes) protect = p => File.SetUnixFileMode(p, PrivateFileSystem.FileMode);
#pragma warning restore CA1416
        return new FileLocalVaultStore(paths.DataDir, protect);
    }
}
