using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Input;
using Avalonia.Input.Platform;
using Avalonia.Threading;

namespace Sanduq.App.Services.Clipboard;

/// <summary>
/// Системный буфер обмена — тонкая обёртка над <see cref="IClipboard"/> Avalonia (в тестах — фейк).
/// Методы можно вызывать из любого потока.
/// </summary>
public interface IClipboardBackend
{
    /// <summary>Положить данные (текст + дополнительные форматы), заменив содержимое буфера.</summary>
    Task SetAsync(IAsyncDataTransfer data);

    /// <summary>Текст в буфере или <c>null</c>.</summary>
    Task<string?> TryGetTextAsync();

    Task ClearAsync();
}

/// <summary>Буфер главного окна; вызовы уходят в UI-поток (так требует Avalonia).</summary>
public sealed class AvaloniaClipboardBackend : IClipboardBackend
{
    private readonly Func<IClipboard?> _clipboard;

    public AvaloniaClipboardBackend() : this(MainWindowClipboard) { }

    public AvaloniaClipboardBackend(Func<IClipboard?> clipboard) => _clipboard = clipboard;

    public Task SetAsync(IAsyncDataTransfer data) =>
        OnUiThread(async () => await Require().SetDataAsync(data));

    public Task<string?> TryGetTextAsync() =>
        OnUiThread(async () => _clipboard() is { } c ? await c.TryGetTextAsync() : null);

    public Task ClearAsync() =>
        OnUiThread(async () => { if (_clipboard() is { } c) await c.ClearAsync(); });

    private IClipboard Require() =>
        _clipboard() ?? throw new InvalidOperationException("Clipboard is not available: no main window.");

    private static Task OnUiThread(Func<Task> action) =>
        Dispatcher.UIThread.CheckAccess() ? action() : Dispatcher.UIThread.InvokeAsync(action);

    private static Task<T> OnUiThread<T>(Func<Task<T>> action) =>
        Dispatcher.UIThread.CheckAccess() ? action() : Dispatcher.UIThread.InvokeAsync(action);

    private static IClipboard? MainWindowClipboard() =>
        Avalonia.Application.Current?.ApplicationLifetime is IClassicDesktopStyleApplicationLifetime { MainWindow: TopLevel window }
            ? window.Clipboard
            : null;
}
