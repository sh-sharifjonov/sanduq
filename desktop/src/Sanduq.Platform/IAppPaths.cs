namespace Sanduq.Platform;

/// <summary>Каталоги приложения (ARCHITECTURE.md §2.2). Пути абсолютные; создаёт их <see cref="PrivateFileSystem"/>.</summary>
public interface IAppPaths
{
    /// <summary>Данные: <c>vault.sanduq</c>, <c>sync-state.json</c>, запасной <c>google-token.bin</c>.</summary>
    string DataDir { get; }

    /// <summary>Настройки: <c>settings.json</c>.</summary>
    string ConfigDir { get; }
}
