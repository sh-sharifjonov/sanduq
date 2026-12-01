namespace Sanduq.Platform;

/// <summary>Открыть ссылку в браузере по умолчанию. Разрешены только <c>http</c> и <c>https</c>.</summary>
public interface IUrlLauncher
{
    /// <summary><c>true</c> — браузер запущен; <c>false</c> — ссылка недопустима или ОС отказала.</summary>
    Task<bool> OpenAsync(string url);
}
