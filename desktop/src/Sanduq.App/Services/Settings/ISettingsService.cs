namespace Sanduq.App.Services;

/// <summary>Таймаут очистки буфера обмена — всё, что нужно воркеру буфера из настроек.</summary>
public interface IClipboardSettings
{
    /// <summary>Через сколько очистить буфер после копирования секрета (текущее значение настроек).</summary>
    TimeSpan ClipboardClearAfter { get; }
}

/// <summary>Настройки приложения (<c>ConfigDir/settings.json</c>).</summary>
public interface ISettingsService : IClipboardSettings
{
    /// <summary>Текущие настройки (загружаются при первом обращении; нет файла или он испорчен — по умолчанию).</summary>
    AppSettings Current { get; }

    /// <summary>Настройки изменились (<see cref="SaveAsync"/>). Приходит в потоке вызывающего.</summary>
    event EventHandler<AppSettings>? Changed;

    /// <summary>Применить (после <see cref="AppSettings.Normalize"/>) и атомарно записать на диск.</summary>
    Task SaveAsync(AppSettings settings, CancellationToken ct = default);
}
