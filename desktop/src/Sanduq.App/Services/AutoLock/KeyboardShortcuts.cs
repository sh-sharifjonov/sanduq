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

    /// <summary><c>Ctrl+B</c> / <c>Cmd+B</c> — копировать логин.</summary>
    public bool IsCopyLogin(Key key, KeyModifiers modifiers) => key == Key.B && modifiers == CommandModifiers;

    /// <summary><c>Ctrl+C</c> / <c>Cmd+C</c> — копировать пароль.</summary>
    public bool IsCopyPassword(Key key, KeyModifiers modifiers) => key == Key.C && modifiers == CommandModifiers;

    /// <summary><c>Ctrl+U</c> / <c>Cmd+U</c> — открыть URL.</summary>
    public bool IsOpenUrl(Key key, KeyModifiers modifiers) => key == Key.U && modifiers == CommandModifiers;

    /// <summary><c>Del</c> — удалить выбранную запись (с подтверждением).</summary>
    public bool IsDeleteEntry(Key key, KeyModifiers modifiers) => key == Key.Delete && modifiers == KeyModifiers.None;

    /// <summary><c>Enter</c> — открыть запись (диалог правки), когда фокус в таблице.</summary>
    public bool IsOpenEntry(Key key, KeyModifiers modifiers) => key is Key.Enter or Key.Return && modifiers == KeyModifiers.None;

    /// <summary><c>F2</c> — переименовать выбранную папку (глобально, не только в дереве).</summary>
    public bool IsRename(Key key, KeyModifiers modifiers) => key == Key.F2 && modifiers == KeyModifiers.None;

    /// <summary><c>Ctrl+G</c> / <c>Cmd+G</c> — генератор.</summary>
    public bool IsGenerator(Key key, KeyModifiers modifiers) => key == Key.G && modifiers == CommandModifiers;
}
