using Sanduq.Core;
using Sanduq.Core.Crypto;

namespace Sanduq.Sync.Tests;

internal static class TestSupport
{
    /// <summary>Минимально допустимые параметры KDF — чтобы тесты шли быстро.</summary>
    public static readonly KdfParams FastKdf = new(KdfParams.MinOps, KdfParams.MinMem);
}

/// <summary>Drive в памяти: один файл, управляемая <see cref="Version"/>, внедряемые ошибки и паузы. Без сети.</summary>
internal sealed class FakeRemoteStorage : IRemoteVaultStorage
{
    public string FileId { get; set; } = "file-1";
    public string? Json { get; set; }
    public long Version { get; set; }

    public int GetInfoCalls, DownloadCalls, UploadCalls;
    public int MaxConcurrent { get; private set; }
    private int _concurrent;

    /// <summary>Ошибка для следующего вызова операции ("info" / "download" / "upload"), одноразовая.</summary>
    public Dictionary<string, Exception> FailNext { get; } = [];
    /// <summary>Выполнить перед операцией (паузы, вмешательство другого устройства), одноразово.</summary>
    public Dictionary<string, Func<Task>> Before { get; } = [];

    /// <summary>«Другое устройство» записало файл в обход SyncEngine.</summary>
    public void WriteExternally(string json) { Json = json; Version++; }

    private RemoteFileInfo Info => new(FileId, Version, DateTimeOffset.UnixEpoch.AddSeconds(Version));

    private async Task EnterAsync(string op, CancellationToken ct)
    {
        MaxConcurrent = Math.Max(MaxConcurrent, Interlocked.Increment(ref _concurrent));
        try
        {
            if (Before.Remove(op, out var hook)) await hook();
            ct.ThrowIfCancellationRequested();
            if (FailNext.Remove(op, out var e)) throw e;
        }
        catch { Interlocked.Decrement(ref _concurrent); throw; }
    }

    private void Leave() => Interlocked.Decrement(ref _concurrent);

    public async Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct)
    {
        await EnterAsync("info", ct);
        try { GetInfoCalls++; return Json is null ? null : Info; }
        finally { Leave(); }
    }

    public async Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct)
    {
        await EnterAsync("download", ct);
        try
        {
            DownloadCalls++;
            return (Json ?? throw new InvalidOperationException("404: no file"), Info);
        }
        finally { Leave(); }
    }

    public async Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
    {
        await EnterAsync("upload", ct);
        try
        {
            UploadCalls++;
            if (existing is null)
            {
                if (Json is not null) throw new InvalidOperationException("Test expects create only into empty Drive.");
                FileId = "file-" + Guid.NewGuid().ToString("N")[..8];
            }
            else if (existing.FileId != FileId || Json is null) throw new InvalidOperationException("404: no such file");
            Json = json;
            Version++;
            return Info;
        }
        finally { Leave(); }
    }
}

/// <summary>Локальная копия в памяти.</summary>
internal sealed class MemoryLocalStore : ILocalVaultStore
{
    public string? Vault { get; set; }
    public SyncState State { get; set; } = SyncState.Empty;
    public int VaultWrites, StateWrites;

    public Task<string?> ReadVaultAsync(CancellationToken ct) => Task.FromResult(Vault);
    public Task WriteVaultAsync(string json, CancellationToken ct) { VaultWrites++; Vault = json; return Task.CompletedTask; }
    public Task<SyncState> ReadStateAsync(CancellationToken ct) => Task.FromResult(State);
    public Task WriteStateAsync(SyncState state, CancellationToken ct) { StateWrites++; State = state; return Task.CompletedTask; }
}

/// <summary>Устройство = свой Vault + своя локальная копия + свой SyncEngine, общий Drive.</summary>
internal sealed class Device(Vault vault, MemoryLocalStore local, SyncEngine engine) : IDisposable
{
    public Vault Vault { get; set; } = vault;
    public MemoryLocalStore Local { get; } = local;
    public SyncEngine Engine { get; } = engine;

    public static async Task<Device> CreateAsync(FakeRemoteStorage remote, string password)
    {
        var local = new MemoryLocalStore();
        var device = new Device(Core.Vault.Create(password, TestSupport.FastKdf), local, new SyncEngine(remote, local));
        await device.Engine.SaveLocalAsync(device.Vault);
        return device;
    }

    public static async Task<Device> OpenFromDriveAsync(FakeRemoteStorage remote, string password)
    {
        var local = new MemoryLocalStore();
        var engine = new SyncEngine(remote, local);
        var vault = await engine.OpenRemoteAsync(password) ?? throw new InvalidOperationException("Drive is empty");
        return new Device(vault, local, engine);
    }

    public async Task EditAsync(Action<Vault> edit)
    {
        edit(Vault);
        await Engine.SaveLocalAsync(Vault);
    }

    public Task<SyncResult> SyncAsync() => Engine.SyncAsync(Vault);

    public IEnumerable<string> Titles => Vault.Data.Entries.Select(e => e.Title).Order();

    /// <summary>Что лежит в локальном файле (открыть его паролем).</summary>
    public IEnumerable<string> LocalTitles(string password)
    {
        using var v = Core.Vault.Open(Local.Vault!, password);
        return v.Data.Entries.Select(e => e.Title).Order().ToList();
    }

    public void Dispose() => Vault.Dispose();
}
