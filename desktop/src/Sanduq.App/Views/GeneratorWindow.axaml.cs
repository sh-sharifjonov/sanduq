using Avalonia.Controls;
using Avalonia.Input;

namespace Sanduq.App.Views;

/// <summary>Окно генератора. Код — только Esc (закрыть).</summary>
public partial class GeneratorWindow : Window
{
    public GeneratorWindow()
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
