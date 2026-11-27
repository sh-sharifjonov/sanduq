using Avalonia;
using Avalonia.Styling;

namespace Sanduq.App.Services;

/// <summary>Применение темы без перезапуска (UI.md §1).</summary>
public interface IThemeService
{
    AppTheme Applied { get; }
    void Apply(AppTheme theme);
}

/// <summary><see cref="Application.RequestedThemeVariant"/>: системная — <see cref="ThemeVariant.Default"/>.</summary>
public sealed class AvaloniaThemeService : IThemeService
{
    public AppTheme Applied { get; private set; } = AppTheme.System;

    public void Apply(AppTheme theme)
    {
        Applied = theme;
        if (Application.Current is not { } app) return;
        app.RequestedThemeVariant = theme switch
        {
            AppTheme.Light => ThemeVariant.Light,
            AppTheme.Dark => ThemeVariant.Dark,
            _ => ThemeVariant.Default,
        };
    }
}
