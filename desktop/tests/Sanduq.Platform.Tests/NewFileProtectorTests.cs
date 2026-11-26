namespace Sanduq.Platform.Tests;

public sealed class NewFileProtectorTests
{
    [Fact]
    public void Windows_mode_has_no_hook() => Assert.Null(new PrivateFileSystem(useUnixModes: false).NewFileProtector);

    [SkippableFact]
    public void Unix_hook_sets_0600()
    {
        Skip.If(OperatingSystem.IsWindows(), "Unix file modes");
        using var dir = new TempDir();
        var path = dir.Combine("f");
        File.WriteAllText(path, "");
        File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead | UnixFileMode.OtherRead);

        new PrivateFileSystem(useUnixModes: true).NewFileProtector!(path);

        Assert.Equal(PrivateFileSystem.FileMode, File.GetUnixFileMode(path));
    }
}
