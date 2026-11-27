using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>Текущее открытое хранилище. Единственный владелец <see cref="Vault"/> после разблокировки.</summary>
public interface IVaultSession
{
    Vault? Current { get; }
    bool IsUnlocked { get; }

    /// <summary>Сделать хранилище текущим (прежнее, если было, блокируется).</summary>
    void Open(Vault vault);

    /// <summary>Затереть ключ и отпустить данные.</summary>
    void Lock();

    /// <summary>
    /// Зашифровать <see cref="Vault.Data"/> и записать в локальный файл, пометив <c>sync-state.json</c> как
    /// <c>dirty</c>, — через <see cref="SyncEngine.SaveLocalAsync"/> единственного движка приложения: он считает
    /// сохранения, поэтому правка во время загрузки в Drive не теряет <c>dirty</c> (SYNC.md). Вызывается после
    /// каждой правки, с UI-потока. Ошибки диска — <see cref="IOException"/> / <see cref="UnauthorizedAccessException"/>.
    /// </summary>
    Task SaveAsync(CancellationToken ct = default);

    /// <summary>
    /// Локальный файл обновлён (<see cref="SaveAsync"/> завершился успешно). Поток — тот, что вызвал SaveAsync.
    /// Подписчик — <c>SyncService</c>: синк через 2 с после последнего сохранения.
    /// </summary>
    event EventHandler? Saved;

    /// <summary>Хранилище заблокировано (после <see cref="Lock"/>, если было открыто). Поток вызывающего.</summary>
    event EventHandler? Locked;
}

public sealed class VaultSession : IVaultSession, IDisposable
{
    private readonly object _gate = new();
    private readonly SyncEngine? _engine;
    private Vault? _current;

    /// <summary>Сессия без локального хранилища: <see cref="SaveAsync"/> недоступен.</summary>
    public VaultSession() { }

    /// <param name="engine">Единственный <see cref="SyncEngine"/> приложения (singleton в DI).</param>
    public VaultSession(SyncEngine engine) => _engine = engine;

    public Vault? Current { get { lock (_gate) return _current; } }
    public bool IsUnlocked => Current is { IsLocked: false };

    public event EventHandler? Saved;

    public void Open(Vault vault)
    {
        ArgumentNullException.ThrowIfNull(vault);
        Vault? previous;
        lock (_gate) { previous = _current; _current = vault; }
        if (!ReferenceEquals(previous, vault)) previous?.Dispose();
    }

    public event EventHandler? Locked;

    public void Lock()
    {
        Vault? previous;
        lock (_gate) { previous = _current; _current = null; }
        if (previous is null) return;
        previous.Dispose();
        Locked?.Invoke(this, EventArgs.Empty);
    }

    public async Task SaveAsync(CancellationToken ct = default)
    {
        var engine = _engine ?? throw new InvalidOperationException("The session has no sync engine.");
        var vault = Current;
        if (vault is not { IsLocked: false }) throw new InvalidOperationException("The vault is locked.");
        // Движок сериализует сохранения и прогоны синка своим замком; vault.Save() — внутри него, на потоке
        // вызывающего (движок не использует ConfigureAwait(false)), чтобы VaultData не читался параллельно с правкой.
        await engine.SaveLocalAsync(vault, ct);
        Saved?.Invoke(this, EventArgs.Empty);
    }

    public void Dispose() => Lock();
}
