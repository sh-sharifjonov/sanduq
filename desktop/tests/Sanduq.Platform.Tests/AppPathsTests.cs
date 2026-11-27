using Sanduq.Platform.Paths;

namespace Sanduq.Platform.Tests;

public class AppPathsTests
{
    private static Func<string, string?> Env(params (string Name, string Value)[] vars) =>
        name => vars.FirstOrDefault(v => v.Name == name).Value;

    // ---- чистые функции: на любой ОС ----

    [Fact]
    public void Linux_defaults_to_local_share_and_config()
    {
        var paths = AppPaths.ForLinux(Env(), "/home/u");
        Assert.Equal(Path.Combine("/home/u", ".local", "share", "sanduq"), paths.DataDir);
        Assert.Equal(Path.Combine("/home/u", ".config", "sanduq"), paths.ConfigDir);
    }

    [Fact]
    public void Linux_uses_absolute_xdg_dirs()
    {
        var paths = AppPaths.ForLinux(Env(("XDG_DATA_HOME", "/data/xdg"), ("XDG_CONFIG_HOME", "/cfg")), "/home/u");
        Assert.Equal(Path.Combine("/data/xdg", "sanduq"), paths.DataDir);
        Assert.Equal(Path.Combine("/cfg", "sanduq"), paths.ConfigDir);
    }

    [Theory]
    [InlineData("")]
    [InlineData("relative/dir")]
    [InlineData("./x")]
    [InlineData("~/data")]
    public void Linux_ignores_empty_or_relative_xdg_values(string value)
    {
        var paths = AppPaths.ForLinux(Env(("XDG_DATA_HOME", value), ("XDG_CONFIG_HOME", value)), "/home/u");
        Assert.Equal(Path.Combine("/home/u", ".local", "share", "sanduq"), paths.DataDir);
        Assert.Equal(Path.Combine("/home/u", ".config", "sanduq"), paths.ConfigDir);
    }

    [Fact]
    public void MacOS_uses_application_support_for_both()
    {
        var paths = AppPaths.ForMacOS("/Users/u");
        var expected = Path.Combine("/Users/u", "Library", "Application Support", "Sanduq");
        Assert.Equal(expected, paths.DataDir);
        Assert.Equal(expected, paths.ConfigDir);
    }

    [Fact]
    public void Windows_uses_local_and_roaming_appdata()
    {
        var local = Path.Combine(Path.GetTempPath(), "Local");
        var roaming = Path.Combine(Path.GetTempPath(), "Roaming");
        var paths = AppPaths.ForWindows(local, roaming);
        Assert.Equal(Path.Combine(local, "Sanduq"), paths.DataDir);
        Assert.Equal(Path.Combine(roaming, "Sanduq"), paths.ConfigDir);
    }

    [Theory]
    [InlineData("")]
    [InlineData("relative")]
    public void Missing_or_relative_home_is_rejected(string home)
    {
        Assert.Throws<PlatformNotSupportedException>(() => AppPaths.ForLinux(Env(), home));
        Assert.Throws<PlatformNotSupportedException>(() => AppPaths.ForMacOS(home));
        Assert.Throws<PlatformNotSupportedException>(() => AppPaths.ForWindows(home, home));
    }

    // ---- реальная ФС ----

    [SkippableFact]
    public void Unix_directories_are_0700_and_files_0600()
    {
        Skip.If(OperatingSystem.IsWindows(), "Unix file modes");
        using var tmp = new TempDir();
        var paths = AppPaths.ForLinux(Env(("XDG_DATA_HOME", tmp.Combine("data")), ("XDG_CONFIG_HOME", tmp.Combine("cfg"))), tmp.Path);
        var files = new PrivateFileSystem(useUnixModes: true);

        files.EnsureDirectory(paths.DataDir);
        files.EnsureDirectory(paths.ConfigDir);
        var file = Path.Combine(paths.DataDir, "vault.sanduq");
        files.WriteAllBytesAtomic(file, [1, 2, 3]);

        Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(paths.DataDir));
        Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(paths.ConfigDir));
        Assert.Equal(PrivateFileSystem.FileMode, File.GetUnixFileMode(file));
        Assert.Equal(new byte[] { 1, 2, 3 }, File.ReadAllBytes(file));
    }

    [SkippableFact]
    public void Unix_existing_permissive_directory_and_file_are_tightened()
    {
        Skip.If(OperatingSystem.IsWindows(), "Unix file modes");
        using var tmp = new TempDir();
        var dir = tmp.Combine("open");
        Directory.CreateDirectory(dir);
        File.SetUnixFileMode(dir, (UnixFileMode)0b111_101_101);   // 0755
        var file = Path.Combine(dir, "f");
        File.WriteAllBytes(file, [9]);
        File.SetUnixFileMode(file, (UnixFileMode)0b110_100_100);   // 0644
        var files = new PrivateFileSystem(useUnixModes: true);

        files.EnsureDirectory(dir);
        files.WriteAllBytesAtomic(file, [7]);

        Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(dir));
        Assert.Equal(PrivateFileSystem.FileMode, File.GetUnixFileMode(file));
        Assert.Equal(new byte[] { 7 }, File.ReadAllBytes(file));
    }

    [Fact]
    public void Atomic_write_replaces_content_and_leaves_no_temp_files()
    {
        using var tmp = new TempDir();
        var files = new PrivateFileSystem(useUnixModes: !OperatingSystem.IsWindows());
        var file = tmp.Combine("sub", "x.bin");

        files.WriteAllBytesAtomic(file, [1]);
        files.WriteAllBytesAtomic(file, [2, 2]);

        Assert.Equal(new byte[] { 2, 2 }, files.ReadAllBytesOrNull(file));
        Assert.Single(Directory.GetFiles(tmp.Combine("sub")));
        files.DeleteIfExists(file);
        files.DeleteIfExists(file);
        Assert.Null(files.ReadAllBytesOrNull(file));
        Assert.Null(files.ReadAllBytesOrNull(tmp.Combine("missing", "y")));
    }

    [SkippableFact]
    public void Linux_create_uses_xdg_environment()
    {
        Skip.IfNot(OperatingSystem.IsLinux(), "Linux only");
        using var tmp = new TempDir();
        // Временные HOME/XDG передаются чистой функции — переменные процесса и профиль не меняются.
        var env = Env(("HOME", tmp.Path), ("XDG_DATA_HOME", tmp.Combine("d")), ("XDG_CONFIG_HOME", tmp.Combine("c")));
        var paths = AppPaths.ForLinux(env, env("HOME")!);
        var files = new PrivateFileSystem(useUnixModes: true);
        files.EnsureDirectory(paths.DataDir);

        Assert.Equal(tmp.Combine("d", "sanduq"), paths.DataDir);
        Assert.True(Directory.Exists(paths.DataDir));
        Assert.Equal(PrivateFileSystem.DirectoryMode, File.GetUnixFileMode(paths.DataDir));
    }

    [SkippableFact]
    public void Windows_real_appdata_folders()
    {
        Skip.IfNot(OperatingSystem.IsWindows(), "Windows only");
        var paths = AppPaths.ForWindows(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData));
        Assert.EndsWith(@"\Sanduq", paths.DataDir);
        Assert.EndsWith(@"\Sanduq", paths.ConfigDir);
        Assert.True(Path.IsPathFullyQualified(paths.DataDir));
    }

    [SkippableFact]
    public void MacOS_real_home()
    {
        Skip.IfNot(OperatingSystem.IsMacOS(), "macOS only");
        var paths = AppPaths.ForMacOS(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
        Assert.EndsWith("/Library/Application Support/Sanduq", paths.DataDir);
    }
}
