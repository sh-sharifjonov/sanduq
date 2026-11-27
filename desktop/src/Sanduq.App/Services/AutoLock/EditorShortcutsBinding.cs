using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Services;

/// <summary>
/// Ctrl/Cmd+N (новая запись), +E (правка), +S (сохранить в редакторе) — только на главном экране.
/// Модификатор выбирает <see cref="KeyboardShortcuts"/>, как для Ctrl/Cmd+L. Tunnel — работает и из полей ввода.
/// </summary>
public static class EditorShortcutsBinding
{
    public static void Attach(Window window, INavigationService navigation, KeyboardShortcuts shortcuts)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(navigation);
        ArgumentNullException.ThrowIfNull(shortcuts);

        window.AddHandler(InputElement.KeyDownEvent, (object? _, KeyEventArgs e) =>
        {
            if (e.Handled || navigation.Current is not VaultViewModel vault) return;
            if (shortcuts.IsNewEntry(e.Key, e.KeyModifiers)) Run(vault.NewEntryCommand, e);
            else if (shortcuts.IsEditEntry(e.Key, e.KeyModifiers)) Run(vault.EditEntryCommand, e);
            else if (shortcuts.IsSave(e.Key, e.KeyModifiers) && vault.Editor is { } editor)
                Run(editor.SaveCommand, e);
        }, RoutingStrategies.Tunnel);
    }

    private static void Run(System.Windows.Input.ICommand command, KeyEventArgs e)
    {
        e.Handled = true;
        if (command.CanExecute(null)) command.Execute(null);
    }
}
