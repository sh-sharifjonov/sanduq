using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Services;

/// <summary>
/// Ctrl/Cmd+N (новая запись), +E (правка), +S (сохранить в редакторе), +G (генератор) — только на главном экране.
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
            if (shortcuts.IsNewEntry(e.Key, e.KeyModifiers)) { Run(vault.NewEntryCommand, e); return; }
            if (shortcuts.IsEditEntry(e.Key, e.KeyModifiers)) { Run(vault.EditEntryCommand, e); return; }
            if (shortcuts.IsSave(e.Key, e.KeyModifiers) && vault.Editor is { } editor) { Run(editor.SaveCommand, e); return; }
            if (shortcuts.IsGenerator(e.Key, e.KeyModifiers)) { Run(vault.OpenGeneratorCommand, e); return; }

            // Копирование/открытие — только когда фокус не в поле ввода и редактор закрыт:
            // иначе Ctrl+C должен копировать выделенный текст, а не пароль записи.
            if (vault.Editor is not null || window.FocusManager?.GetFocusedElement() is TextBox) return;
            if (shortcuts.IsCopyLogin(e.Key, e.KeyModifiers)) Run(vault.CopyUsernameCommand, e);
            else if (shortcuts.IsCopyPassword(e.Key, e.KeyModifiers)) Run(vault.CopyPasswordCommand, e);
            else if (shortcuts.IsOpenUrl(e.Key, e.KeyModifiers)) Run(vault.OpenUrlCommand, e);
            // Del / Enter / F2 — без модификаторов, из таблицы или дерева (не из TextBox: там Del стирает текст).
            else if (shortcuts.IsDeleteEntry(e.Key, e.KeyModifiers)) Run(vault.RequestDeleteEntryCommand, e);
            else if (shortcuts.IsOpenEntry(e.Key, e.KeyModifiers)) Run(vault.EditEntryCommand, e);
            else if (shortcuts.IsRename(e.Key, e.KeyModifiers)) Run(vault.BeginRenameCommand, e);
        }, RoutingStrategies.Tunnel);
    }

    /// <summary>
    /// Окна-диалоги (редактор, генератор): <c>Ctrl+S</c> сохраняет открытую запись, <c>Ctrl+G</c> открывает генератор.
    /// </summary>
    public static void AttachDialog(Window window, INavigationService navigation, KeyboardShortcuts shortcuts)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(navigation);
        ArgumentNullException.ThrowIfNull(shortcuts);

        window.AddHandler(InputElement.KeyDownEvent, (object? _, KeyEventArgs e) =>
        {
            if (e.Handled || navigation.Current is not VaultViewModel vault) return;
            if (shortcuts.IsGenerator(e.Key, e.KeyModifiers)) Run(vault.OpenGeneratorCommand, e);
            else if (shortcuts.IsSave(e.Key, e.KeyModifiers) && vault.Editor is { } editor) Run(editor.SaveCommand, e);
        }, RoutingStrategies.Tunnel);
    }

    private static void Run(System.Windows.Input.ICommand command, KeyEventArgs e)
    {
        e.Handled = true;
        if (command.CanExecute(null)) command.Execute(null);
    }
}
