using Sanduq.Core;
using Sanduq.Platform.Paths;
using Sanduq.Platform.Secrets;
using Sanduq.Platform.SessionLock;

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

    /// <summary>
    /// Блокировка экрана / сон ОС: <see cref="WindowsSessionLockMonitor"/> / <see cref="MacSessionLockMonitor"/> /
    /// <see cref="LinuxSessionLockMonitor"/>; не удалось подключиться (нет D-Bus, logind, хранителя экрана) —
    /// <see cref="UnsupportedSessionLockMonitor"/> (<c>IsSupported == false</c>, показывается в Настройках).
    /// </summary>
    public required ISessionLockMonitor SessionLockMonitor { get; init; }

    /// <summary>Маркер «секрет» для буфера обмена этой ОС (<see cref="SecretClipboardFormats.For"/>).</summary>
    public ClipboardSecretMarker ClipboardMarker { get; init; } = ClipboardSecretMarker.None;
    /// <summary>Модификатор горячих клавиш (<c>Ctrl+L</c> / <c>Cmd+L</c>): <c>Cmd</c> на macOS, иначе <c>Ctrl</c>.</summary>
    public CommandModifierKey CommandModifier { get; init; } = CommandModifierKey.Control;

    /// <summary>Открытие ссылок в браузере ОС (только <c>http</c>/<c>https</c>).</summary>
    public IUrlLauncher UrlLauncher { get; init; } = new ShellUrlLauncher();

    /// <summary>Меню — системное (macOS <c>NativeMenu</c>), а не строка внутри окна.</summary>
    public bool UsesNativeMenuBar { get; init; }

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
                SessionLockMonitor = new WindowsSessionLockMonitor(),
                ClipboardMarker = ClipboardSecretMarker.Windows,
            };
        }
        else if (OperatingSystem.IsMacOS())
        {
            services = new PlatformServices
            {
                Paths = AppPaths.ForMacOS(EnvOr(getEnv, "HOME", Environment.SpecialFolder.UserProfile)),
                Files = new PrivateFileSystem(useUnixModes: true),
                SecretStore = new KeychainSecretStore(),
                SessionLockMonitor = (ISessionLockMonitor?)MacSessionLockMonitor.TryCreate() ?? new UnsupportedSessionLockMonitor(),
                ClipboardMarker = ClipboardSecretMarker.MacOS,
                CommandModifier = CommandModifierKey.Meta,
                UsesNativeMenuBar = true,
            };
        }
        else if (OperatingSystem.IsLinux())
        {
            var paths = AppPaths.ForLinux(getEnv, EnvOr(getEnv, "HOME", Environment.SpecialFolder.UserProfile));
            var files = new PrivateFileSystem(useUnixModes: true);
            // Синхронно при старте; внутри везде ConfigureAwait(false) — блокировка UI-потока не зависнет.
            ISecretStore? secretService = SecretServiceStore.TryConnectAsync().GetAwaiter().GetResult();
            ISessionLockMonitor? lockMonitor = LinuxSessionLockMonitor.TryCreateAsync().GetAwaiter().GetResult();
            services = new PlatformServices
            {
                Paths = paths, Files = files,
                SecretStore = secretService ?? new VaultKeySecretStore(files, paths, unlockedVault),
                SessionLockMonitor = lockMonitor ?? new UnsupportedSessionLockMonitor(),
                // Avalonia 11 на Linux — X11 (на Wayland через XWayland, который передаёт все MIME-типы).
                ClipboardMarker = ClipboardSecretMarker.Kde,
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

    public void Dispose()
    {
        (SessionLockMonitor as IDisposable)?.Dispose();
        (SecretStore as IDisposable)?.Dispose();
    }

    /// <summary>Переменная окружения, иначе каталог, который сообщает ОС.</summary>
    private static string EnvOr(Func<string, string?> getEnv, string name, Environment.SpecialFolder folder)
    {
        var value = getEnv(name);
        return string.IsNullOrEmpty(value) ? Environment.GetFolderPath(folder) : value;
    }
}
