using System.Text.Json.Serialization;
using Sanduq.Platform;

namespace Sanduq.App.Services;

/// <summary>Тема интерфейса (UI.md §1): по умолчанию — как в системе.</summary>
public enum AppTheme { System, Light, Dark }

/// <summary>
/// Настройки Desktop — <c>ConfigDir/settings.json</c> (ARCHITECTURE.md, «Хранение на Desktop»). Секретов не содержит.
/// Значения вне пределов приводятся к ближайшей границе (<see cref="Normalize"/>).
/// </summary>
public sealed record AppSettings
{
    /// <summary>Автоблокировка без ввода, минуты (SECURITY.md §4: 5, пределы 1–60 — как у <see cref="IdleLockTimer"/>).</summary>
    public int IdleLockMinutes { get; init; } = DefaultIdleLockMinutes;

    /// <summary>Очистка буфера обмена после копирования секрета, секунды (SECURITY.md §4: 30, пределы 10–300).</summary>
    public int ClipboardClearSeconds { get; init; } = DefaultClipboardClearSeconds;

    public AppTheme Theme { get; init; } = AppTheme.System;

    public static readonly int DefaultIdleLockMinutes = (int)IdleLockTimer.DefaultTimeout.TotalMinutes;
    public static readonly int MinIdleLockMinutes = (int)IdleLockTimer.MinTimeout.TotalMinutes;
    public static readonly int MaxIdleLockMinutes = (int)IdleLockTimer.MaxTimeout.TotalMinutes;
    public const int DefaultClipboardClearSeconds = 30;
    public const int MinClipboardClearSeconds = 10;
    public const int MaxClipboardClearSeconds = 300;

    public static AppSettings Default { get; } = new();

    [JsonIgnore]
    public TimeSpan IdleLockTimeout => TimeSpan.FromMinutes(IdleLockMinutes);

    [JsonIgnore]
    public TimeSpan ClipboardClearAfter => TimeSpan.FromSeconds(ClipboardClearSeconds);

    /// <summary>Привести значения к допустимым пределам (файл могли править руками).</summary>
    public AppSettings Normalize() => this with
    {
        IdleLockMinutes = Math.Clamp(IdleLockMinutes, MinIdleLockMinutes, MaxIdleLockMinutes),
        ClipboardClearSeconds = Math.Clamp(ClipboardClearSeconds, MinClipboardClearSeconds, MaxClipboardClearSeconds),
        Theme = Enum.IsDefined(Theme) ? Theme : AppTheme.System,
    };
}
