using Sanduq.Core;
using Sanduq.Core.Crypto;

namespace Sanduq.Platform.Tests;

/// <summary>Временный каталог, удаляемый после теста. Профиль пользователя не трогается.</summary>
internal sealed class TempDir : IDisposable
{
    public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "sanduq-tests-" + Guid.NewGuid().ToString("N"));

    public TempDir() => Directory.CreateDirectory(Path);

    public string Combine(params string[] parts) => System.IO.Path.Combine([Path, .. parts]);

    public void Dispose()
    {
        try { Directory.Delete(Path, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}

internal sealed record TestPaths(string DataDir, string ConfigDir) : IAppPaths;

internal static class TestVaults
{
    public static readonly KdfParams FastKdf = new(KdfParams.MinOps, KdfParams.MinMem);

    public static Vault Create() => Vault.Create("correct horse battery staple", FastKdf);
}
