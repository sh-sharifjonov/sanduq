using Avalonia.Input;
using Sanduq.Platform;

namespace Sanduq.App.Services;

/// <summary>
/// Горячие клавиши (UI.md, «Горячие клавиши»): модификатор команд — <c>Ctrl</c> или <c>Cmd</c> — выбирает
/// <see cref="PlatformServices.CommandModifier"/>, App ОС не проверяет.
/// </summary>
public sealed class KeyboardShortcuts(CommandModifierKey modifier)
{
    /// <summary>Модификатор команд в терминах Avalonia.</summary>
    public KeyModifiers CommandModifiers { get; } =
        modifier == CommandModifierKey.Meta ? KeyModifiers.Meta : KeyModifiers.Control;

    /// <summary><c>Ctrl+L</c> / <c>Cmd+L</c> — заблокировать.</summary>
    public KeyGesture LockGesture => new(Key.L, CommandModifiers);

    public bool IsLock(Key key, KeyModifiers modifiers) => key == Key.L && modifiers == CommandModifiers;

    /// <summary><c>Ctrl+N</c> / <c>Cmd+N</c> — новая запись.</summary>
    public bool IsNewEntry(Key key, KeyModifiers modifiers) => key == Key.N && modifiers == CommandModifiers;

    /// <summary><c>Ctrl+E</c> / <c>Cmd+E</c> — правка записи.</summary>
    public bool IsEditEntry(Key key, KeyModifiers modifiers) => key == Key.E && modifiers == CommandModifiers;

    /// <summary><c>Ctrl+S</c> / <c>Cmd+S</c> — сохранить запись в редакторе.</summary>
    public bool IsSave(Key key, KeyModifiers modifiers) => key == Key.S && modifiers == CommandModifiers;
}
