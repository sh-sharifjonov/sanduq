using System.Diagnostics.CodeAnalysis;

namespace Sanduq.Platform;

/// <summary>
/// Файлы, видимые только текущему пользователю (ARCHITECTURE.md §2.2). На Unix каталоги — <c>0700</c>,
/// файлы — <c>0600</c> (<see cref="File.SetUnixFileMode(string, UnixFileMode)"/>); на Windows — ACL профиля
/// пользователя по умолчанию. Какой режим — решает <see cref="PlatformServices.Create"/>, не этот класс.
/// </summary>
public sealed class PrivateFileSystem(bool useUnixModes)
{
    public const UnixFileMode DirectoryMode = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute;
    public const UnixFileMode FileMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;

    public bool UsesUnixModes => useUnixModes;

    /// <summary>Создать каталог (с родителями) и выставить ему <c>0700</c>, в т.ч. если он уже был.</summary>
    [SuppressMessage("Interoperability", "CA1416", Justification = "Вызывается только при useUnixModes (не Windows).")]
    public void EnsureDirectory(string path)
    {
        if (useUnixModes) Directory.CreateDirectory(path, DirectoryMode);
        else Directory.CreateDirectory(path);
        if (useUnixModes) File.SetUnixFileMode(path, DirectoryMode);
    }

    /// <summary>
    /// Атомарно записать файл: <c>tmp</c> (сразу <c>0600</c>) → flush → rename поверх старого.
    /// Каталог создаётся при необходимости.
    /// </summary>
    [SuppressMessage("Interoperability", "CA1416", Justification = "Вызывается только при useUnixModes (не Windows).")]
    public void WriteAllBytesAtomic(string path, ReadOnlySpan<byte> bytes)
    {
        var dir = Path.GetDirectoryName(Path.GetFullPath(path))!;
        EnsureDirectory(dir);
        var tmp = Path.Combine(dir, $".{Path.GetFileName(path)}.{Guid.NewGuid():N}.tmp");
        try
        {
            var options = new FileStreamOptions { Mode = System.IO.FileMode.CreateNew, Access = FileAccess.Write };
            if (useUnixModes) options.UnixCreateMode = FileMode;
            using (var stream = new FileStream(tmp, options))
            {
                stream.Write(bytes);
                stream.Flush(flushToDisk: true);
            }
            File.Move(tmp, path, overwrite: true);
            if (useUnixModes) File.SetUnixFileMode(path, FileMode);
        }
        finally
        {
            if (File.Exists(tmp)) File.Delete(tmp);
        }
    }

    /// <summary>
    /// Хук <c>protectNewFile</c> для <c>Sanduq.Sync.FileLocalVaultStore</c>: на Unix — <c>0600</c> новому файлу,
    /// на Windows — <c>null</c> (ACL профиля по умолчанию).
    /// </summary>
    public Action<string>? NewFileProtector => useUnixModes ? ProtectFile : null;

    [SuppressMessage("Interoperability", "CA1416", Justification = "Вызывается только при useUnixModes (не Windows).")]
    private static void ProtectFile(string path) => File.SetUnixFileMode(path, FileMode);

    /// <summary>Содержимое файла или <c>null</c>, если его нет.</summary>
    public byte[]? ReadAllBytesOrNull(string path)
    {
        try { return File.ReadAllBytes(path); }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }
    }

    public void DeleteIfExists(string path)
    {
        if (File.Exists(path)) File.Delete(path);
    }
}
