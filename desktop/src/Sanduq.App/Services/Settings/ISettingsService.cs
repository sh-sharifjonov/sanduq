using Sanduq.App.Services.Clipboard;

namespace Sanduq.App.Services;

/// <summary>
/// Настройки приложения (<c>ConfigDir/settings.json</c>). Таймаут очистки буфера буфер читает через
/// <see cref="IClipboardClearSettings"/> — его реализует этот же сервис (одна регистрация).
/// </summary>
public interface ISettingsService : IClipboardClearSettings
{
    /// <summary>Текущие настройки (загружаются при первом обращении; нет файла или он испорчен — по умолчанию).</summary>
    AppSettings Current { get; }

    /// <summary>Настройки изменились (<see cref="SaveAsync"/>). Приходит в потоке вызывающего.</summary>
    event EventHandler<AppSettings>? Changed;

    /// <summary>Применить (после <see cref="AppSettings.Normalize"/>) и атомарно записать на диск.</summary>
    Task SaveAsync(AppSettings settings, CancellationToken ct = default);
}
