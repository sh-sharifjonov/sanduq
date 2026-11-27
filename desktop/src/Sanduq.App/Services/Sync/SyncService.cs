using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Services;

/// <summary>Что показывает строка статуса (UI.md §2, «Строка статуса синхронизации»).</summary>
public enum SyncIndicator
{
    /// <summary>Хранилище заблокировано — синк не идёт.</summary>
    Inactive,
    /// <summary>Вход в Google ещё не выполнен.</summary>
    NotSignedIn,
    /// <summary>Вход есть, но успешного синка ещё не было.</summary>
    NeverSynced,
    Synced,
    Offline,
    NeedsPassword,
    RemoteMissing,
    DifferentVault,
    UpdateRequired,
    AuthRequired,
    AccessRevoked,
    RemoteCorrupted,
    /// <summary>Локальная ошибка (диск) — изменения в памяти и, по возможности, на диске.</summary>
    Failed,
}

/// <summary>Состояние для строки статуса.</summary>
/// <param name="IsSyncing">Идёт прогон (поверх последнего итога — «⟳ Синхронизация…»).</param>
/// <param name="LastSyncedAt">Последний успешный синк (<c>sync-state.json</c>).</param>
/// <param name="RetryAt">Для <see cref="SyncIndicator.Offline"/> — когда будет повтор.</param>
public sealed record SyncSnapshot(SyncIndicator Indicator, bool IsSyncing, DateTimeOffset? LastSyncedAt, DateTimeOffset? RetryAt)
{
    public static SyncSnapshot Inactive { get; } = new(SyncIndicator.Inactive, false, null, null);
}

/// <summary>Синхронизация открытого хранилища в App (SYNC.md, «Когда синхронизировать»). Вызовы — с UI-потока.</summary>
public interface ISyncService
{
    SyncSnapshot Snapshot { get; }

    /// <summary>Изменился <see cref="Snapshot"/> (в UI-потоке).</summary>
    event EventHandler? SnapshotChanged;

    bool IsStarted { get; }

    /// <summary>После разблокировки: синк сразу и каждые 5 минут.</summary>
    Task StartAsync();

    /// <summary>При блокировке: таймеры и текущий прогон отменяются.</summary>
    void Stop();

    /// <summary>Кнопка «Синхронизировать».</summary>
    Task SyncNowAsync();

    /// <summary>Окно стало активным (возврат на передний план).</summary>
    void NotifyWindowActivated();

    /// <summary>Ответ на «нужен пароль»: <see cref="SyncEngine.MergeWithPasswordAsync"/> с последним удалённым файлом.</summary>
    Task<SyncResult> MergeWithPasswordAsync(string masterPassword);

    /// <summary>Ответ на «файл пропал» после подтверждения: <see cref="SyncEngine.RecreateRemoteAsync"/>.</summary>
    Task RecreateRemoteAsync();

    /// <summary>Вход в Google в браузере, затем синк.</summary>
    Task SignInAsync(CancellationToken ct);

    /// <summary>
    /// Выход из Google (Настройки): удалить сохранённый токен и забыть вход в памяти; текущий прогон отменяется,
    /// строка статуса — «не выполнен вход». Ошибка хранилища секретов — <see cref="SecretStoreException"/>.
    /// </summary>
    Task SignOutAsync();

    /// <summary>
    /// Синк изменил открытое хранилище (<see cref="SyncStatus.Merged"/>): экран перестраивается. В UI-потоке.
    /// </summary>
    event EventHandler? VaultChanged;
}

/// <summary>
/// Триггеры SYNC.md поверх <see cref="SyncEngine"/>: после разблокировки (<see cref="StartAsync"/>), после
/// сохранения (<see cref="IVaultSession.SaveAsync"/> пишет через <see cref="SyncEngine.SaveLocalAsync"/>, затем
/// <see cref="IVaultSession.Saved"/> — синк через <see cref="SaveDebounce"/> после последнего сохранения), при активации окна (не чаще
/// <see cref="ActivationThrottle"/>), каждые <see cref="PeriodicInterval"/> и по кнопке. Один синк одновременно и
/// схлопывание повторов — в движке. <see cref="SyncStatus.Offline"/> — повтор через <see cref="SyncResult.RetryAfter"/>
/// (<see cref="SyncBackoff"/>).
/// </summary>
/// <remarks>
/// Все обращения к vault и движку — в UI-потоке (движок не потокобезопасен относительно <c>Vault</c>);
/// таймеры переходят туда через <see cref="IUiDispatcher"/>. Ввод пароля для <see cref="SyncStatus.NeedsPassword"/>
/// делает Argon2 в UI-потоке (<c>Vault.MergeFrom</c> правит открытый vault) — редкий случай, окно на долю секунды
/// не отвечает.
/// </remarks>
public sealed class SyncService : ISyncService, IDisposable
{
    public static readonly TimeSpan SaveDebounce = TimeSpan.FromSeconds(2);
    public static readonly TimeSpan PeriodicInterval = TimeSpan.FromMinutes(5);
    public static readonly TimeSpan ActivationThrottle = TimeSpan.FromSeconds(30);

    private readonly SyncEngine _engine;
    private readonly IVaultSession _session;
    private readonly IGoogleAccount _account;
    private readonly TimeProvider _time;
    private readonly IUiDispatcher _ui;

    private bool _started;
    private int _generation;                 // растёт при Stop: итоги старых прогонов отбрасываются
    private CancellationTokenSource? _cts;
    private ITimer? _periodic, _debounce, _retry;
    private int _running;
    private DateTimeOffset? _lastRunAt;
    private string? _remoteJson;             // для NeedsPassword
    private string? _differentVaultJson;     // удалённый файл, оказавшийся чужим хранилищем
    private SyncIndicator _indicator = SyncIndicator.Inactive;
    private DateTimeOffset? _lastSyncedAt, _retryAt;
    private SyncSnapshot _snapshot = SyncSnapshot.Inactive;

    public SyncService(SyncEngine engine, IVaultSession session, IGoogleAccount account, TimeProvider time, IUiDispatcher ui)
    {
        _engine = engine;
        _session = session;
        _account = account;
        _time = time;
        _ui = ui;
        _session.Saved += OnSaved;
        _session.Locked += OnLocked;   // любой путь блокировки (таймер, монитор ОС, Ctrl/Cmd+L, кнопка)
    }

    public SyncSnapshot Snapshot => _snapshot;
    public event EventHandler? SnapshotChanged;
    public event EventHandler? VaultChanged;
    public bool IsStarted => _started;

    /// <summary>Последний запущенный прогон (тесты ждут его).</summary>
    internal Task LastRun { get; private set; } = Task.CompletedTask;

    public async Task StartAsync()
    {
        if (_started) return;
        _started = true;
        var generation = ++_generation;
        _cts = new CancellationTokenSource();
        _periodic = _time.CreateTimer(_ => _ui.Post(() => RunAsync()), null, PeriodicInterval, PeriodicInterval);

        var state = await _engine.GetStateAsync();
        if (generation != _generation) return;
        _lastSyncedAt = state.LastSyncedAt;
        _indicator = state.LastSyncedAt is null ? SyncIndicator.NeverSynced : SyncIndicator.Synced;
        Publish();

        try { await _account.PersistPendingLoginAsync(CancellationToken.None); }
        catch (SecretStoreException) { }   // токен останется в памяти до следующей разблокировки
        if (generation != _generation) return;
        await RunAsync();
    }

    public void Stop()
    {
        if (!_started) return;
        _started = false;
        _generation++;
        _cts?.Cancel();
        _cts?.Dispose();
        _cts = null;
        DisposeTimers();
        _running = 0;
        _remoteJson = null;
        _differentVaultJson = null;
        _indicator = SyncIndicator.Inactive;
        _lastSyncedAt = _retryAt = null;
        _lastRunAt = null;
        Publish();
    }

    public Task SyncNowAsync() => _started ? RunAsync() : Task.CompletedTask;

    public void NotifyWindowActivated()
    {
        if (!_started) return;
        if (_lastRunAt is { } last && _time.GetUtcNow() - last < ActivationThrottle) return;
        RunAsync();
    }

    public async Task<SyncResult> MergeWithPasswordAsync(string masterPassword)
    {
        var vault = _session.Current;
        var remoteJson = _remoteJson;
        if (!_started || vault is null || remoteJson is null)
            throw new InvalidOperationException("No pending remote file to merge.");
        var generation = _generation;
        var ct = _cts!.Token;
        BeginRun();
        SyncResult result;
        try { result = await _engine.MergeWithPasswordAsync(vault, remoteJson, masterPassword, ct); }
        finally { EndRun(generation); }
        if (generation != _generation) return result;
        if (result.Status == SyncStatus.WrongPassword) { Publish(); return result; }   // остаёмся в «нужен пароль»
        if (result.Status == SyncStatus.DifferentVault) _differentVaultJson = remoteJson;
        await ApplyAsync(result, generation);
        return result;
    }

    public async Task RecreateRemoteAsync()
    {
        var vault = _session.Current;
        if (!_started || vault is null || _indicator != SyncIndicator.RemoteMissing) return;
        var generation = _generation;
        var ct = _cts!.Token;
        BeginRun();
        SyncResult result;
        try { result = await _engine.RecreateRemoteAsync(vault, ct); }
        catch (OperationCanceledException) { return; }
        finally { EndRun(generation); }
        if (generation == _generation) await ApplyAsync(result, generation);
    }

    public async Task SignInAsync(CancellationToken ct)
    {
        await _account.SignInAsync(ct);
        if (_started) await RunAsync();
    }

    public async Task SignOutAsync()
    {
        await _account.SignOutAsync(CancellationToken.None);
        if (!_started) return;
        // Прогон со старым входом больше не нужен: отменить его и отбросить итог.
        _generation++;
        _cts?.Cancel();
        _cts?.Dispose();
        _cts = new CancellationTokenSource();
        _running = 0;
        _debounce?.Dispose();
        _debounce = null;
        CancelRetry();
        _remoteJson = null;
        _differentVaultJson = null;
        _indicator = SyncIndicator.NotSignedIn;
        Publish();
    }

    public void Dispose()
    {
        _session.Saved -= OnSaved;
        _session.Locked -= OnLocked;
        Stop();
    }

    // ---- прогоны ----

    private Task RunAsync()
    {
        var run = RunCoreAsync();
        LastRun = run;
        return run;
    }

    private async Task RunCoreAsync()
    {
        var vault = _session.Current;
        if (!_started || vault is null || vault.IsLocked) return;
        var generation = _generation;
        var ct = _cts!.Token;
        _lastRunAt = _time.GetUtcNow();

        bool connected;
        try { connected = await _account.TryConnectAsync(ct); }
        catch (OperationCanceledException) { return; }
        catch (SecretStoreException) { connected = false; }
        if (generation != _generation) return;
        if (!connected)
        {
            _indicator = SyncIndicator.NotSignedIn;
            Publish();
            return;
        }

        BeginRun();
        SyncResult? result;
        try { result = await _engine.SyncAsync(vault, ct); }
        catch (OperationCanceledException) { return; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { result = null; }
        finally { EndRun(generation); }
        if (generation != _generation) return;

        if (result is null)
        {
            _indicator = SyncIndicator.Failed;
            Publish();
            return;
        }
        await ApplyAsync(result, generation);
    }

    private void BeginRun()
    {
        _running++;
        Publish();
    }

    private void EndRun(int generation)
    {
        if (generation != _generation) return;   // Stop уже обнулил счётчик
        _running--;
    }

    private async Task ApplyAsync(SyncResult result, int generation)
    {
        if (result.Status != SyncStatus.Offline) CancelRetry();
        if (result.Status == SyncStatus.Merged) VaultChanged?.Invoke(this, EventArgs.Empty);
        if (result.IsSuccess)
        {
            _remoteJson = null;
            _differentVaultJson = null;
            var state = await _engine.GetStateAsync();
            if (generation != _generation) return;
            _lastSyncedAt = state.LastSyncedAt;
        }

        switch (result.Status)
        {
            case SyncStatus.UpToDate or SyncStatus.Uploaded or SyncStatus.Merged:
                _indicator = SyncIndicator.Synced;
                break;
            case SyncStatus.Offline:
                var delay = result.RetryAfter ?? SyncBackoff.Initial;
                ScheduleRetry(delay);
                _indicator = SyncIndicator.Offline;
                break;
            case SyncStatus.NeedsPassword:
                _remoteJson = result.RemoteJson;
                // Без пароля чужое хранилище не отличить от смены пароля (SYNC.md): если этот файл уже
                // оказался чужим, не просим пароль снова.
                _indicator = result.RemoteJson is not null && result.RemoteJson == _differentVaultJson
                    ? SyncIndicator.DifferentVault
                    : SyncIndicator.NeedsPassword;
                break;
            case SyncStatus.WrongPassword:
                _indicator = SyncIndicator.NeedsPassword;
                break;
            case SyncStatus.DifferentVault:
                _remoteJson = null;
                _indicator = SyncIndicator.DifferentVault;
                break;
            case SyncStatus.RemoteMissing: _indicator = SyncIndicator.RemoteMissing; break;
            case SyncStatus.AuthRequired: _indicator = SyncIndicator.AuthRequired; break;
            case SyncStatus.AccessRevoked: _indicator = SyncIndicator.AccessRevoked; break;
            case SyncStatus.RemoteCorrupted: _indicator = SyncIndicator.RemoteCorrupted; break;
            case SyncStatus.UpdateRequired: _indicator = SyncIndicator.UpdateRequired; break;
        }
        Publish();
    }

    private void ScheduleRetry(TimeSpan delay)
    {
        _retry?.Dispose();
        _retryAt = _time.GetUtcNow() + delay;
        _retry = _time.CreateTimer(_ => _ui.Post(() => RunAsync()), null, delay, Timeout.InfiniteTimeSpan);
    }

    private void CancelRetry()
    {
        _retry?.Dispose();
        _retry = null;
        _retryAt = null;
    }

    // ---- сохранения и блокировка ----

    // Файл уже записан (IVaultSession.SaveAsync → SyncEngine.SaveLocalAsync); здесь — только debounce синка.
    private void OnSaved(object? sender, EventArgs e) => _ui.Post(ScheduleDebouncedSync);

    private void ScheduleDebouncedSync()
    {
        if (!_started || _session.Current is not { IsLocked: false }) return;
        _debounce?.Dispose();
        _debounce = _time.CreateTimer(_ => _ui.Post(() => RunAsync()), null, SaveDebounce, Timeout.InfiniteTimeSpan);
    }

    // Блокировка всегда идёт в UI-потоке (AutoLockService переводит туда таймер и монитор ОС): остановить сразу,
    // чтобы ни один прогон не начался с закрытым хранилищем.
    private void OnLocked(object? sender, EventArgs e) => Stop();

    private void DisposeTimers()
    {
        _periodic?.Dispose();
        _debounce?.Dispose();
        _retry?.Dispose();
        _periodic = _debounce = _retry = null;
    }

    private void Publish()
    {
        var snapshot = new SyncSnapshot(_indicator, _started && _running > 0, _lastSyncedAt,
            _indicator == SyncIndicator.Offline ? _retryAt : null);
        if (snapshot == _snapshot) return;
        _snapshot = snapshot;
        SnapshotChanged?.Invoke(this, EventArgs.Empty);
    }
}
