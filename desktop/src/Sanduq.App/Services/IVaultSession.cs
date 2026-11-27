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
    /// Зашифровать <see cref="Vault.Data"/> и записать в локальный файл (<see cref="ILocalVaultStore"/>), пометив
    /// <c>sync-state.json</c> как <c>dirty</c>. Вызывается после каждой правки. Сохранения идут строго по очереди.
    /// Ошибки диска — <see cref="IOException"/> / <see cref="UnauthorizedAccessException"/>.
    /// </summary>
    Task SaveAsync(CancellationToken ct = default);

    /// <summary>Локальный файл обновлён (<see cref="SaveAsync"/> завершился успешно). Поток — тот, что вызвал SaveAsync.</summary>
    event EventHandler? Saved;

    /// <summary>Хранилище заблокировано (после <see cref="Lock"/>, если было открыто). Поток вызывающего.</summary>
    event EventHandler? Locked;
}

public sealed class VaultSession : IVaultSession, IDisposable
{
    private readonly object _gate = new();
    private readonly SemaphoreSlim _saveGate = new(1, 1);
    private readonly ILocalVaultStore? _store;
    private Vault? _current;

    /// <summary>Сессия без локального хранилища: <see cref="SaveAsync"/> недоступен.</summary>
    public VaultSession() { }

    public VaultSession(ILocalVaultStore store) => _store = store;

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
        var store = _store ?? throw new InvalidOperationException("The session has no local vault store.");
        await _saveGate.WaitAsync(ct);
        try
        {
            var vault = Current;
            if (vault is not { IsLocked: false }) throw new InvalidOperationException("The vault is locked.");
            // Шифрование без KDF — быстрое; на вызывающем (UI) потоке, чтобы VaultData не читался параллельно с правкой.
            var json = vault.Save();
            await store.WriteVaultAsync(json, ct);
            var state = await store.ReadStateAsync(ct);
            if (!state.Dirty) await store.WriteStateAsync(state with { Dirty = true }, ct);
        }
        finally { _saveGate.Release(); }
        Saved?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>Сообщить подписчикам <see cref="Saved"/> (вызывает код, который правит хранилище).</summary>
    public void RaiseSaved() => Saved?.Invoke(this, EventArgs.Empty);

    public void Dispose() => Lock();
}
