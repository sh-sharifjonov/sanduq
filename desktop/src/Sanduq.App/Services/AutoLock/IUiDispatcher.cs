using Avalonia.Threading;

namespace Sanduq.App.Services;

/// <summary>Переход в UI-поток (события таймера и монитора блокировки приходят из фоновых потоков).</summary>
public interface IUiDispatcher
{
    void Post(Action action);
}

/// <summary><see cref="Dispatcher.UIThread"/>.</summary>
public sealed class AvaloniaUiDispatcher : IUiDispatcher
{
    public void Post(Action action) => Dispatcher.UIThread.Post(action);
}
