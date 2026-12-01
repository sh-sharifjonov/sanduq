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

    /// <summary>
    /// Колонки таблицы записей (UI.md §2): порядок, видимость, ширина в пикселях. Пусто — набор по умолчанию;
    /// недостающие колонки дополняются, неизвестные отбрасываются (<see cref="Normalize"/>).
    /// </summary>
    public IReadOnlyList<EntryColumnSetting> EntryColumns { get; init; } = [];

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
        EntryColumns = NormalizeColumns(EntryColumns),
    };

    /// <summary>Равенство по значению, включая колонки поэлементно (по умолчанию record сравнивает список по ссылке).</summary>
    public bool Equals(AppSettings? other) =>
        other is not null && IdleLockMinutes == other.IdleLockMinutes && ClipboardClearSeconds == other.ClipboardClearSeconds
        && Theme == other.Theme && (EntryColumns ?? []).SequenceEqual(other.EntryColumns ?? []);

    public override int GetHashCode() => HashCode.Combine(IdleLockMinutes, ClipboardClearSeconds, Theme, (EntryColumns ?? []).Count);

    /// <summary>Отбрасывает неизвестные и повторные колонки, ограничивает ширину. Пустой список остаётся пустым (= по умолчанию).</summary>
    private static List<EntryColumnSetting> NormalizeColumns(IReadOnlyList<EntryColumnSetting>? saved)
    {
        var result = new List<EntryColumnSetting>();
        foreach (var column in saved ?? [])
        {
            if (column is null || !EntryColumnKeys.All.Contains(column.Key) || result.Any(c => c.Key == column.Key)) continue;
            var width = double.IsFinite(column.Width) ? column.Width : EntryColumnKeys.DefaultWidth(column.Key);
            result.Add(column with
            {
                Visible = column.Visible || column.Key == EntryColumnKeys.Title,   // «Название» скрыть нельзя
                Width = Math.Clamp(width, EntryColumnKeys.MinWidth, EntryColumnKeys.MaxWidth),
            });
        }
        return result;
    }
}

/// <summary>Колонка таблицы записей в настройках: ключ, видимость, ширина.</summary>
public sealed record EntryColumnSetting(string Key, bool Visible, double Width);

/// <summary>Ключи колонок таблицы записей и их ширины по умолчанию.</summary>
public static class EntryColumnKeys
{
    public const string Title = "title";
    public const string Username = "username";
    public const string Password = "password";
    public const string Url = "url";
    public const string Updated = "updated";

    public const double MinWidth = 48;
    public const double MaxWidth = 1200;

    /// <summary>Порядок колонок слева направо.</summary>
    public static IReadOnlyList<string> All { get; } = [Title, Username, Password, Url, Updated];

    /// <summary>Полный набор колонок в порядке <see cref="All"/>: сохранённые значения, недостающие — по умолчанию.</summary>
    public static IReadOnlyList<EntryColumnSetting> Resolve(IReadOnlyList<EntryColumnSetting>? saved) =>
        All.Select(k => saved?.FirstOrDefault(c => c.Key == k) ?? new EntryColumnSetting(k, true, DefaultWidth(k))).ToList();

    public static double DefaultWidth(string key) => key switch
    {
        Title => 200,
        Username => 160,
        Password => 100,
        Url => 200,
        _ => 110,
    };
}
