namespace Sanduq.Platform.Paths;

/// <summary>
/// Каталоги приложения по таблице ARCHITECTURE.md §2.2. Фабрики — чистые функции от окружения
/// (переменные и домашний каталог передаются явно), поэтому тестируются на любой ОС.
/// </summary>
public sealed record AppPaths(string DataDir, string ConfigDir) : IAppPaths
{
    public const string AppName = "Sanduq";
    public const string LinuxAppName = "sanduq";

    /// <summary>Windows: <c>%LOCALAPPDATA%\Sanduq</c> (данные), <c>%APPDATA%\Sanduq</c> (настройки).</summary>
    public static AppPaths ForWindows(string localAppData, string roamingAppData) => new(
        Path.Combine(RequireAbsolute(localAppData, "LOCALAPPDATA"), AppName),
        Path.Combine(RequireAbsolute(roamingAppData, "APPDATA"), AppName));

    /// <summary>macOS: данные и настройки — <c>~/Library/Application Support/Sanduq</c>.</summary>
    public static AppPaths ForMacOS(string home)
    {
        var dir = Path.Combine(RequireAbsolute(home, "HOME"), "Library", "Application Support", AppName);
        return new(dir, dir);
    }

    /// <summary>
    /// Linux (XDG Base Directory): <c>$XDG_DATA_HOME/sanduq</c> и <c>$XDG_CONFIG_HOME/sanduq</c>, по умолчанию
    /// <c>~/.local/share</c> и <c>~/.config</c>. Пустые и относительные значения XDG игнорируются (спецификация XDG).
    /// </summary>
    public static AppPaths ForLinux(Func<string, string?> getEnv, string home)
    {
        ArgumentNullException.ThrowIfNull(getEnv);
        RequireAbsolute(home, "HOME");
        var data = XdgDir(getEnv("XDG_DATA_HOME")) ?? Path.Combine(home, ".local", "share");
        var config = XdgDir(getEnv("XDG_CONFIG_HOME")) ?? Path.Combine(home, ".config");
        return new(Path.Combine(data, LinuxAppName), Path.Combine(config, LinuxAppName));
    }

    /// <summary>По XDG путь валиден, только если он абсолютный (POSIX: начинается с '/').</summary>
    private static string? XdgDir(string? value) =>
        !string.IsNullOrEmpty(value) && value.StartsWith('/') ? value : null;

    private static string RequireAbsolute(string? path, string what)
    {
        if (string.IsNullOrEmpty(path) || !Path.IsPathRooted(path))
            throw new PlatformNotSupportedException($"Cannot determine the {what} directory.");
        return path;
    }
}
