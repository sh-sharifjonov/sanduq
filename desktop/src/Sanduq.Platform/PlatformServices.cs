using Sanduq.Core;
using Sanduq.Platform.Paths;
using Sanduq.Platform.Secrets;

namespace Sanduq.Platform;

/// <summary>
/// Платформенные сервисы текущей ОС (ARCHITECTURE.md §2.2). <see cref="Create"/> — единственное место
/// с <c>OperatingSystem.IsXxx()</c> для выбора реализаций (кроме загрузчика libsodium в Core).
/// </summary>
public sealed class PlatformServices : IDisposable
{
    public required IAppPaths Paths { get; init; }
    public required PrivateFileSystem Files { get; init; }
    public required ISecretStore SecretStore { get; init; }

    /// <summary>До M3 — <see cref="UnsupportedSessionLockMonitor"/> (<c>IsSupported == false</c>).</summary>
    public required ISessionLockMonitor SessionLockMonitor { get; init; }

    /// <summary>
    /// Выбрать реализации для текущей ОС и создать каталоги (<c>0700</c> на Unix).
    /// </summary>
    /// <param name="unlockedVault">
    /// Текущее открытое хранилище (или <c>null</c>) — для запасного <see cref="VaultKeySecretStore"/>
    /// на Linux без Secret Service.
    /// </param>
    public static PlatformServices Create(Func<Vault?> unlockedVault) =>
        Create(unlockedVault, Environment.GetEnvironmentVariable);

    /// <summary>То же с явным окружением (тесты подставляют временные HOME / XDG / LOCALAPPDATA).</summary>
    internal static PlatformServices Create(Func<Vault?> unlockedVault, Func<string, string?> getEnv)
    {
        ArgumentNullException.ThrowIfNull(unlockedVault);
        ArgumentNullException.ThrowIfNull(getEnv);
        PlatformServices services;
        if (OperatingSystem.IsWindows())
        {
            var paths = AppPaths.ForWindows(
                EnvOr(getEnv, "LOCALAPPDATA", Environment.SpecialFolder.LocalApplicationData),
                EnvOr(getEnv, "APPDATA", Environment.SpecialFolder.ApplicationData));
            var files = new PrivateFileSystem(useUnixModes: false);
            services = new PlatformServices
            {
                Paths = paths, Files = files,
                SecretStore = new DpapiSecretStore(files, Path.Combine(paths.DataDir, DpapiSecretStore.DirectoryName)),
                SessionLockMonitor = new UnsupportedSessionLockMonitor(),
            };
        }
        else if (OperatingSystem.IsMacOS())
        {
            services = new PlatformServices
            {
                Paths = AppPaths.ForMacOS(EnvOr(getEnv, "HOME", Environment.SpecialFolder.UserProfile)),
                Files = new PrivateFileSystem(useUnixModes: true),
                SecretStore = new KeychainSecretStore(),
                SessionLockMonitor = new UnsupportedSessionLockMonitor(),
            };
        }
        else if (OperatingSystem.IsLinux())
        {
            var paths = AppPaths.ForLinux(getEnv, EnvOr(getEnv, "HOME", Environment.SpecialFolder.UserProfile));
            var files = new PrivateFileSystem(useUnixModes: true);
            // Синхронно при старте; внутри везде ConfigureAwait(false) — блокировка UI-потока не зависнет.
            ISecretStore? secretService = SecretServiceStore.TryConnectAsync().GetAwaiter().GetResult();
            services = new PlatformServices
            {
                Paths = paths, Files = files,
                SecretStore = secretService ?? new VaultKeySecretStore(files, paths, unlockedVault),
                SessionLockMonitor = new UnsupportedSessionLockMonitor(),
            };
        }
        else
        {
            throw new PlatformNotSupportedException("Sanduq Desktop supports Windows, macOS and Linux.");
        }

        services.Files.EnsureDirectory(services.Paths.DataDir);
        services.Files.EnsureDirectory(services.Paths.ConfigDir);
        return services;
    }

    public void Dispose() => (SecretStore as IDisposable)?.Dispose();

    /// <summary>Переменная окружения, иначе каталог, который сообщает ОС.</summary>
    private static string EnvOr(Func<string, string?> getEnv, string name, Environment.SpecialFolder folder)
    {
        var value = getEnv(name);
        return string.IsNullOrEmpty(value) ? Environment.GetFolderPath(folder) : value;
    }
}
