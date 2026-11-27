namespace Sanduq.Platform;

/// <summary>
/// Модификатор команд приложения (UI.md, «Горячие клавиши»): <c>Ctrl</c> на Windows и Linux, <c>Cmd</c> на macOS.
/// Выбирает <see cref="PlatformServices.Create"/>; App переводит его в модификатор своего UI-фреймворка.
/// </summary>
public enum CommandModifierKey
{
    /// <summary><c>Ctrl</c> — Windows, Linux.</summary>
    Control,

    /// <summary><c>Cmd</c> (⌘) — macOS.</summary>
    Meta,
}
