using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;

namespace Sanduq.App.Services;

/// <summary>
/// Подключение окна к <see cref="AutoLockService"/> (ARCHITECTURE.md §2.2): ввод (<c>KeyDown</c>, <c>TextInput</c>,
/// <c>PointerMoved/Pressed</c>, <c>PointerWheelChanged</c>, в т.ч. уже обработанный) → активность;
/// <c>Activated</c> / <c>Deactivated</c> → фокус; <c>Ctrl+L</c> / <c>Cmd+L</c> → блокировка.
/// </summary>
public static class AutoLockWindowBinding
{
    public static void Attach(Window window, AutoLockService autoLock, KeyboardShortcuts shortcuts)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(autoLock);
        ArgumentNullException.ThrowIfNull(shortcuts);

        void Activity(object? sender, RoutedEventArgs e) => autoLock.ReportActivity();

        // Tunnel: окно видит клавишу раньше полей ввода, поэтому Ctrl+L работает и из TextBox.
        window.AddHandler(InputElement.KeyDownEvent, (object? _, KeyEventArgs e) =>
        {
            autoLock.ReportActivity();
            if (!e.Handled && shortcuts.IsLock(e.Key, e.KeyModifiers))
            {
                e.Handled = true;
                autoLock.Lock();
            }
        }, RoutingStrategies.Tunnel, handledEventsToo: true);
        window.AddHandler(InputElement.TextInputEvent, Activity, RoutingStrategies.Tunnel, handledEventsToo: true);
        window.AddHandler(InputElement.PointerPressedEvent, Activity, RoutingStrategies.Tunnel, handledEventsToo: true);
        window.AddHandler(InputElement.PointerMovedEvent, Activity, RoutingStrategies.Tunnel, handledEventsToo: true);
        window.AddHandler(InputElement.PointerWheelChangedEvent, Activity, RoutingStrategies.Tunnel, handledEventsToo: true);

        window.Activated += (_, _) => autoLock.SetWindowFocused(true);
        window.Deactivated += (_, _) => autoLock.SetWindowFocused(false);
    }
}
