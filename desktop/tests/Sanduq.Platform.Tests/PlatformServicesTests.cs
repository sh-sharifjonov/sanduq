using Sanduq.Platform.Secrets;

namespace Sanduq.Platform.Tests;

public class PlatformServicesTests
{
    [Fact]
    public void Create_picks_implementations_for_current_os_and_creates_private_dirs()
    {
        using var tmp = new TempDir();
        // Временный профиль: HOME / XDG / APPDATA указывают во временный каталог.
        var env = new Dictionary<string, string>
        {
            ["HOME"] = tmp.Path,
            ["XDG_DATA_HOME"] = tmp.Combine("xdg-data"),
            ["XDG_CONFIG_HOME"] = tmp.Combine("xdg-config"),
            ["LOCALAPPDATA"] = tmp.Combine("Local"),
            ["APPDATA"] = tmp.Combine("Roaming"),
        };

        using var services = PlatformServices.Create(() => null, name => env.GetValueOrDefault(name));

        Assert.StartsWith(tmp.Path, services.Paths.DataDir);
        Assert.StartsWith(tmp.Path, services.Paths.ConfigDir);
        Assert.True(Directory.Exists(services.Paths.DataDir));
        Assert.True(Directory.Exists(services.Paths.ConfigDir));
        // M3: монитор блокировки по ОС; подробно — SessionLockMonitorTests.
        Assert.Equal(services.SessionLockMonitor is not UnsupportedSessionLockMonitor, services.SessionLockMonitor.IsSupported);
        // M3: маркер «секрет» для буфера обмена по ОС.
        var expectedMarker = OperatingSystem.IsWindows() ? ClipboardSecretMarker.Windows
            : OperatingSystem.IsMacOS() ? ClipboardSecretMarker.MacOS
            : ClipboardSecretMarker.Kde;
        Assert.Equal(expectedMarker, services.ClipboardMarker);

        // Ctrl+L / Cmd+L (UI.md, «Горячие клавиши»): Cmd — только на macOS.
        Assert.Equal(OperatingSystem.IsMacOS() ? CommandModifierKey.Meta : CommandModifierKey.Control,
            services.CommandModifier);

        if (OperatingSystem.IsWindows())
        {
            Assert.IsType<DpapiSecretStore>(services.SecretStore);
            Assert.False(services.Files.UsesUnixModes);
        }
        else
        {
            Assert.True(services.Files.UsesUnixModes);
            Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(services.Paths.DataDir));
            Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(services.Paths.ConfigDir));
        }
        if (OperatingSystem.IsMacOS()) Assert.IsType<KeychainSecretStore>(services.SecretStore);
        if (OperatingSystem.IsLinux())
        {
            Assert.Equal(tmp.Combine("xdg-data", "sanduq"), services.Paths.DataDir);
            // Есть Secret Service — он; нет (CI) — запасной вариант, и это видно по IsOsBacked.
            Assert.True(services.SecretStore is SecretServiceStore or VaultKeySecretStore);
            Assert.Equal(services.SecretStore is SecretServiceStore, services.SecretStore.IsOsBacked);
        }
    }

    [Fact]
    public void Unsupported_session_lock_monitor_reports_unsupported()
    {
        var monitor = new UnsupportedSessionLockMonitor();
        monitor.Locked += (_, _) => { };
        Assert.False(monitor.IsSupported);
    }
}
