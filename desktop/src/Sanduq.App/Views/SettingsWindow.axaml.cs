using Avalonia.Controls;
using Avalonia.Input;

namespace Sanduq.App.Views;

/// <summary>Окно настроек (немодальное). Код — только Esc (закрыть).</summary>
public partial class SettingsWindow : Window
{
    public SettingsWindow()
    {
        InitializeComponent();
        KeyDown += (_, e) =>
        {
            if (e.Key != Key.Escape) return;
            e.Handled = true;
            Close();
        };
    }
}
