using Sanduq.App.Services;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

/// <summary>Выполняет «переход в UI-поток» сразу (таймеры FakeTimeProvider срабатывают внутри Advance).</summary>
internal sealed class InlineUiDispatcher : IUiDispatcher
{
    public static readonly InlineUiDispatcher Instance = new();
    public void Post(Action action) => action();
}

/// <summary>Drive в памяти: один файл, управляемая версия, одноразовые ошибки. Без сети.</summary>
internal sealed class FakeRemoteStorage : IRemoteVaultStorage
{
    public string FileId { get; set; } = "file-1";
    public string? Json { get; set; }
    public long Version { get; set; }
    public int GetInfoCalls, DownloadCalls, UploadCalls;

    /// <summary>Ошибка для следующего вызова операции ("info" / "download" / "upload"), одноразовая.</summary>
    public Dictionary<string, Exception> FailNext { get; } = [];

    /// <summary>«Другое устройство» записало файл.</summary>
    public void WriteExternally(string json) { Json = json; Version++; }

    /// <summary>Файл удалили в Drive.</summary>
    public void Delete() => Json = null;

    private RemoteFileInfo Info => new(FileId, Version, DateTimeOffset.UnixEpoch.AddSeconds(Version));

    private void Enter(string op, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (FailNext.Remove(op, out var e)) throw e;
    }

    public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct)
    {
        Enter("info", ct);
        GetInfoCalls++;
        return Task.FromResult(Json is null ? null : Info);
    }

    public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct)
    {
        Enter("download", ct);
        DownloadCalls++;
        return Task.FromResult((Json ?? throw new RemoteStorageException(RemoteErrorKind.Transient, "404"), Info));
    }

    public Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
    {
        Enter("upload", ct);
        UploadCalls++;
        if (existing is null) FileId = "file-" + Guid.NewGuid().ToString("N")[..8];
        Json = json;
        Version++;
        return Task.FromResult(Info);
    }
}

/// <summary>Аккаунт Google без браузера: <see cref="SignInAsync"/> «входит» в <see cref="Drive"/>.</summary>
internal sealed class FakeGoogleAccount : IGoogleAccount
{
    public FakeRemoteStorage Drive { get; } = new();
    public bool SignedIn { get; set; }
    public bool Configured { get; set; } = true;
    /// <summary>Ошибка следующего входа (отказ в браузере и т. п.).</summary>
    public Exception? SignInError { get; set; }
    public int SignInCalls, PersistCalls;

    public IRemoteVaultStorage? Remote => SignedIn ? Drive : null;
    public string? Email { get; set; }

    public void EnsureConfigured()
    {
        if (!Configured) throw new OAuthConfigException("sanduq.oauth.json not found (test).");
    }

    public Task<bool> TryConnectAsync(CancellationToken ct) => Task.FromResult(SignedIn && Configured);

    public Task SignInAsync(CancellationToken ct)
    {
        SignInCalls++;
        EnsureConfigured();
        ct.ThrowIfCancellationRequested();
        if (SignInError is { } e) { SignInError = null; throw e; }
        SignedIn = true;
        return Task.CompletedTask;
    }

    public Task PersistPendingLoginAsync(CancellationToken ct) { PersistCalls++; return Task.CompletedTask; }

    public int SignOutCalls;

    public Task SignOutAsync(CancellationToken ct)
    {
        SignOutCalls++;
        SignedIn = false;
        return Task.CompletedTask;
    }
}
