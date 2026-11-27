namespace Sanduq.App.Services;

/// <summary>
/// Единая блокировка хранилища (кнопка 🔒, <c>Ctrl/Cmd+L</c>, бездействие, блокировка экрана / сон ОС):
/// <see cref="IVaultSession.Lock"/> (затирает ключ), остановка таймера бездействия, переход на экран
/// разблокировки — экран, с которого ушли, стирает своё состояние в <c>OnNavigatedFrom</c>.
/// </summary>
public interface IVaultLocker
{
    /// <summary>Заблокировать. Только из UI-потока. Хранилище не открыто — ничего не делает.</summary>
    void Lock();

    /// <summary>Хранилище заблокировано (после <see cref="IVaultSession.Lock"/>, до перехода на экран разблокировки).</summary>
    event EventHandler? Locked;
}
