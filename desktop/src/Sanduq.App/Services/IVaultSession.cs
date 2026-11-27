using Sanduq.Core;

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
    /// В <see cref="Current"/> сохранена правка. Подписчик — <c>SyncService</c>: записывает vault через
    /// <c>SyncEngine.SaveLocalAsync</c> (dirty) и запускает синк через 2 с (SYNC.md, «Когда синхронизировать»).
    /// </summary>
    event EventHandler? Saved;
}

public sealed class VaultSession : IVaultSession, IDisposable
{
    private readonly object _gate = new();
    private Vault? _current;

    public Vault? Current { get { lock (_gate) return _current; } }
    public bool IsUnlocked => Current is { IsLocked: false };

    public void Open(Vault vault)
    {
        ArgumentNullException.ThrowIfNull(vault);
        Vault? previous;
        lock (_gate) { previous = _current; _current = vault; }
        if (!ReferenceEquals(previous, vault)) previous?.Dispose();
    }

    public void Lock()
    {
        Vault? previous;
        lock (_gate) { previous = _current; _current = null; }
        previous?.Dispose();
    }

    public event EventHandler? Saved;

    /// <summary>Сообщить подписчикам <see cref="Saved"/> (вызывает код, который правит хранилище).</summary>
    public void RaiseSaved() => Saved?.Invoke(this, EventArgs.Empty);

    public void Dispose() => Lock();
}
