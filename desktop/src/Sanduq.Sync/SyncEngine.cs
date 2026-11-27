using System.Text.Json;
using Sanduq.Core;
using Sanduq.Core.Format;

namespace Sanduq.Sync;

/// <summary>
/// Клиентская синхронизация локальной копии с Drive — алгоритм строго по docs/SYNC.md.
/// </summary>
/// <remarks>
/// <para>Одновременно идёт один прогон. Вызов <see cref="SyncAsync"/> во время прогона ставит «ещё один
/// прогон после текущего» (несколько таких вызовов схлопываются в один) и получает его результат.</para>
/// <para><see cref="Vault"/> не потокобезопасен. Движок не использует <c>ConfigureAwait(false)</c>:
/// обращения к vault (Save / TryMergeFrom / MergeFrom) идут в контексте вызывающего (UI-поток в App).</para>
/// <para>Состояние (<see cref="SyncState"/>) принадлежит движку: локальные сохранения идут через
/// <see cref="SaveLocalAsync"/>, чтобы правка во время загрузки не потеряла флаг dirty.</para>
/// </remarks>
public sealed class SyncEngine
{
    private readonly IRemoteVaultStorage _remote;
    private readonly ILocalVaultStore _local;
    private readonly TimeProvider _clock;

    private readonly SemaphoreSlim _io = new(1, 1);   // локальный файл + sync-state.json
    private SyncState? _state;                        // кэш sync-state.json (под _io)
    private long _localEdits;                         // счётчик SaveLocalAsync (под _io)

    private readonly object _gate = new();            // мьютекс прогонов
    private bool _running;
    private Queued? _queued;
    private int _transientFailures;

    private sealed record Queued(TaskCompletionSource<SyncResult> Tcs, Vault Vault, CancellationToken Ct);

    public SyncEngine(IRemoteVaultStorage remote, ILocalVaultStore local, TimeProvider? clock = null)
    {
        _remote = remote;
        _local = local;
        _clock = clock ?? TimeProvider.System;
    }

    /// <summary>Текущее состояние синхронизации (для индикатора в UI).</summary>
    public async Task<SyncState> GetStateAsync(CancellationToken ct = default)
    {
        await _io.WaitAsync(ct);
        try { return await LoadStateAsync(ct); }
        finally { _io.Release(); }
    }

    /// <summary>
    /// Записать текущее состояние vault локально и пометить dirty. Вызывать после каждой правки
    /// (затем — синк с debounce 2 с). Не ходит в сеть.
    /// </summary>
    public async Task SaveLocalAsync(Vault vault, CancellationToken ct = default)
    {
        await _io.WaitAsync(ct);
        try
        {
            // Save — под _io: иначе более старый снимок мог бы перезаписать результат слияния.
            await _local.WriteVaultAsync(vault.Save(), ct);
            _localEdits++;
            await StoreStateAsync((await LoadStateAsync(ct)) with { Dirty = true }, ct);
        }
        finally { _io.Release(); }
    }

    /// <summary>Синхронизировать (SYNC.md, «Алгоритм»). Ошибки сети и формата — статусом, не исключением.</summary>
    public Task<SyncResult> SyncAsync(Vault vault, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(vault);
        lock (_gate)
        {
            if (_running)
            {
                var tcs = _queued?.Tcs ?? new TaskCompletionSource<SyncResult>(TaskCreationOptions.RunContinuationsAsynchronously);
                _queued = new Queued(tcs, vault, ct);   // последний запрос задаёт vault и токен
                return tcs.Task;
            }
            _running = true;
        }
        var first = new TaskCompletionSource<SyncResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        _ = RunLoopAsync(new Queued(first, vault, ct));
        return first.Task;
    }

    /// <summary>
    /// Ответ на <see cref="SyncStatus.NeedsPassword"/>: слить удалённый файл с паролем (его заголовок
    /// становится текущим), сохранить локально и повторить синк. Неверный пароль, чужое хранилище,
    /// повреждённый файл — статусом, ничего не изменив.
    /// </summary>
    public async Task<SyncResult> MergeWithPasswordAsync(Vault vault, string remoteJson, string masterPassword,
        CancellationToken ct = default)
    {
        try { vault.MergeFrom(remoteJson, masterPassword); }
        catch (WrongPasswordException e) { return new SyncResult(SyncStatus.WrongPassword) { Error = e }; }
        catch (VaultFormatException e) { return FromBadRemote(remoteJson, e); }
        // MergeFrom бросает базовый VaultException ровно в одном случае: пароль подошёл, а vault key другой.
        catch (VaultException e) { return new SyncResult(SyncStatus.DifferentVault) { Error = e }; }

        await SaveLocalAsync(vault, ct);
        return await SyncAsync(vault, ct);
    }

    /// <summary>
    /// После <see cref="SyncStatus.RemoteMissing"/> и подтверждения пользователя: забыть прежний файл
    /// в Drive и загрузить локальную копию как новую.
    /// </summary>
    public async Task<SyncResult> RecreateRemoteAsync(Vault vault, CancellationToken ct = default)
    {
        await _io.WaitAsync(ct);
        try
        {
            var state = await LoadStateAsync(ct);
            await StoreStateAsync(state with { RemoteFileId = null, LastSyncedVersion = null }, ct);
        }
        finally { _io.Release(); }
        return await SyncAsync(vault, ct);
    }

    /// <summary>
    /// Первый запуск «локально нет, в Drive есть»: скачать, открыть паролем, сохранить локально.
    /// null — в Drive файла нет. Бросает WrongPasswordException / VaultFormatException / RemoteStorageException.
    /// </summary>
    public async Task<Vault?> OpenRemoteAsync(string masterPassword, CancellationToken ct = default)
    {
        if (await _remote.GetInfoAsync(ct) is null) return null;
        var (json, info) = await _remote.DownloadAsync(ct);
        var vault = Vault.Open(json, masterPassword, _clock);
        try
        {
            await _io.WaitAsync(ct);
            try
            {
                await _local.WriteVaultAsync(json, ct);
                await StoreStateAsync(new SyncState(info.FileId, info.Version, _clock.GetUtcNow(), Dirty: false), ct);
            }
            finally { _io.Release(); }
            return vault;
        }
        catch { vault.Dispose(); throw; }
    }

    // ---- прогоны ----

    private async Task RunLoopAsync(Queued job)
    {
        while (true)
        {
            try { job.Tcs.TrySetResult(await RunGuardedAsync(job.Vault, job.Ct)); }
            catch (OperationCanceledException e) { job.Tcs.TrySetCanceled(e.CancellationToken); }
            catch (Exception e) { job.Tcs.TrySetException(e); }

            lock (_gate)
            {
                if (_queued is null) { _running = false; return; }
                job = _queued;
                _queued = null;
            }
        }
    }

    private async Task<SyncResult> RunGuardedAsync(Vault vault, CancellationToken ct)
    {
        SyncResult result;
        try { result = await RunOnceAsync(vault, ct); }
        catch (RemoteStorageException e) { result = FromRemoteError(e.Kind, e); }
        catch (HttpRequestException e) { result = FromRemoteError(RemoteErrorKind.Transient, e); }
        catch (TimeoutException e) { result = FromRemoteError(RemoteErrorKind.Transient, e); }
        catch (TaskCanceledException e) when (!ct.IsCancellationRequested)   // таймаут HttpClient
        { result = FromRemoteError(RemoteErrorKind.Transient, e); }

        if (result.Status == SyncStatus.Offline)
        {
            _transientFailures++;
            return result with { RetryAfter = SyncBackoff.Delay(_transientFailures) };
        }
        _transientFailures = 0;
        return result;
    }

    private static SyncResult FromRemoteError(RemoteErrorKind kind, Exception e) => kind switch
    {
        RemoteErrorKind.Unauthorized => new SyncResult(SyncStatus.AuthRequired) { Error = e },
        RemoteErrorKind.Forbidden => new SyncResult(SyncStatus.AccessRevoked) { Error = e },
        _ => new SyncResult(SyncStatus.Offline) { Error = e },
    };

    private async Task<SyncResult> RunOnceAsync(Vault vault, CancellationToken ct)
    {
        var absorbed = await AbsorbDuplicatesAsync(vault, ct);
        var result = await SyncMainFileAsync(vault, ct);
        // Удалять лишние файлы можно только когда их содержимое точно лежит в основном файле.
        if (absorbed.Count > 0 && result.Status is SyncStatus.Uploaded or SyncStatus.Merged)
        {
            foreach (var fileId in absorbed)
            {
                try { await _remote.DeleteDuplicateAsync(fileId, ct); }
                // Не удалось — не страшно: файл останется лишним, следующий синк слит его повторно.
                catch (Exception e) when (e is RemoteStorageException or HttpRequestException or TimeoutException) { }
            }
        }
        return result;
    }

    /// <summary>
    /// Несколько файлов <c>vault.sanduq</c> (гонка при создании, повтор создания после таймаута):
    /// слить лишние в vault без пароля и сохранить локально (dirty). Файлы, которые без пароля не
    /// сливаются (другое хранилище / пароль сменён) или не читаются, остаются в Drive нетронутыми.
    /// </summary>
    private async Task<List<string>> AbsorbDuplicatesAsync(Vault vault, CancellationToken ct)
    {
        var duplicates = await _remote.ListDuplicatesAsync(ct);
        var absorbed = new List<string>();
        foreach (var duplicate in duplicates)
        {
            var json = await _remote.DownloadDuplicateAsync(duplicate.FileId, ct);
            try
            {
                if (vault.TryMergeFrom(json) == MergeOutcome.Merged) absorbed.Add(duplicate.FileId);
            }
            catch (VaultFormatException) { }
        }
        if (absorbed.Count > 0) await SaveLocalAsync(vault, ct);
        return absorbed;
    }

    private async Task<SyncResult> SyncMainFileAsync(Vault vault, CancellationToken ct)
    {
        var info = await _remote.GetInfoAsync(ct);
        var state = await GetStateAsync(ct);   // после сетевого запроса — самое свежее dirty

        if (info is null)                                               // в Drive файла нет
        {
            if (state.RemoteFileId is not null) return new SyncResult(SyncStatus.RemoteMissing);
            var (json, edits) = await SnapshotAsync(vault, ct);
            info = await _remote.UploadAsync(json, null, ct);
            await CommitAsync(info, edits, ct);
            return new SyncResult(SyncStatus.Uploaded);
        }

        if (info.FileId == state.RemoteFileId && info.Version == state.LastSyncedVersion)   // удалённо без изменений
        {
            if (!state.Dirty)
            {
                await CommitAsync(info, edits: null, ct);               // только lastSyncedAt
                return new SyncResult(SyncStatus.UpToDate);
            }
            var (json, edits) = await SnapshotAsync(vault, ct);
            info = await _remote.UploadAsync(json, info, ct);
            await CommitAsync(info, edits, ct);
            return new SyncResult(SyncStatus.Uploaded);
        }

        // удалённо есть изменения
        var (remoteJson, downloaded) = await _remote.DownloadAsync(ct);
        MergeOutcome outcome;
        try { outcome = vault.TryMergeFrom(remoteJson); }
        catch (VaultFormatException e) { return FromBadRemote(remoteJson, e); }   // Drive не перезаписываем
        if (outcome == MergeOutcome.PasswordChangedElsewhere)
            return new SyncResult(SyncStatus.NeedsPassword) { RemoteJson = remoteJson };

        // результат слияния — сразу локально, затем в Drive
        string merged;
        long mergedEdits;
        await _io.WaitAsync(ct);
        try
        {
            mergedEdits = _localEdits;
            merged = vault.Save();
            await _local.WriteVaultAsync(merged, ct);
        }
        finally { _io.Release(); }

        info = await _remote.UploadAsync(merged, downloaded, ct);
        await CommitAsync(info, mergedEdits, ct);
        return new SyncResult(SyncStatus.Merged);
    }

    /// <summary>
    /// Файл не читается: записан более новой версией формата («обновите приложение») или повреждён
    /// (восстановить из ревизии Drive). В обоих случаях запись в Drive запрещена.
    /// </summary>
    private static SyncResult FromBadRemote(string remoteJson, VaultFormatException e) =>
        new(IsNewerFormat(remoteJson) ? SyncStatus.UpdateRequired : SyncStatus.RemoteCorrupted) { Error = e };

    private static bool IsNewerFormat(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            return root.ValueKind == JsonValueKind.Object
                && root.TryGetProperty("format", out var format) && format.ValueKind == JsonValueKind.String
                && format.GetString() == VaultEnvelope.FormatName
                && root.TryGetProperty("version", out var version) && version.TryGetInt64(out var v)
                && v > VaultEnvelope.CurrentVersion;
        }
        catch (JsonException) { return false; }
    }

    /// <summary>Снимок для загрузки и номер последнего локального сохранения, которое в него вошло.</summary>
    private async Task<(string Json, long Edits)> SnapshotAsync(Vault vault, CancellationToken ct)
    {
        await _io.WaitAsync(ct);
        try { return (vault.Save(), _localEdits); }   // счётчик под тем же замком, что и SaveLocalAsync
        finally { _io.Release(); }
    }

    /// <summary>
    /// Зафиксировать загрузку/проверку. dirty снимается, только если после снимка не было
    /// <see cref="SaveLocalAsync"/> (<paramref name="edits"/> = null — загрузки не было, dirty не трогаем).
    /// </summary>
    private async Task CommitAsync(RemoteFileInfo info, long? edits, CancellationToken ct)
    {
        await _io.WaitAsync(ct);
        try
        {
            var state = await LoadStateAsync(ct);
            var dirty = edits is null ? state.Dirty : _localEdits != edits;
            await StoreStateAsync(new SyncState(info.FileId, info.Version, _clock.GetUtcNow(), dirty), ct);
        }
        finally { _io.Release(); }
    }

    private async Task<SyncState> LoadStateAsync(CancellationToken ct) =>
        _state ??= await _local.ReadStateAsync(ct);

    private async Task StoreStateAsync(SyncState state, CancellationToken ct)
    {
        await _local.WriteStateAsync(state, ct);   // каждое изменение — сразу в sync-state.json
        _state = state;
    }
}
