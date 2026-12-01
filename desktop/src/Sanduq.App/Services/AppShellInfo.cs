namespace Sanduq.App.Services;

/// <summary>
/// Особенности оболочки текущей ОС, нужные виду без проверок ОС: на macOS меню системное (<c>NativeMenu</c>),
/// на Windows/Linux — строка меню внутри окна.
/// </summary>
public sealed record AppShellInfo(bool UsesNativeMenuBar);
