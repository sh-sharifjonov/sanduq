using Sanduq.Sync;

namespace Sanduq.Cli.Tests;

/// <summary>Консоль со сценарием ввода; весь вывод копится для проверок.</summary>
internal sealed class ScriptedTerminal(params string[] inputs) : ITerminal
{
    private readonly Queue<string> _inputs = new(inputs);
    public List<string> Out { get; } = [];
    public List<string> Err { get; } = [];
    public List<string> Prompts { get; } = [];
    public List<string> SecretPrompts { get; } = [];

    public string AllOutput => string.Join('\n', Out.Concat(Err).Concat(Prompts).Concat(SecretPrompts));

    public void WriteLine(string text = "") => Out.Add(text);
    public void WriteError(string text) => Err.Add(text);

    public string? ReadLine(string prompt)
    {
        Prompts.Add(prompt);
        return _inputs.TryDequeue(out var s) ? s : null;
    }

    public string? ReadSecret(string prompt)
    {
        SecretPrompts.Add(prompt);
        return _inputs.TryDequeue(out var s) ? s : null;
    }

    public int Remaining => _inputs.Count;
}

/// <summary>Drive в памяти: один файл, внедряемая ошибка. Без сети.</summary>
internal sealed class MemoryRemote : IRemoteVaultStorage
{
    public string? Json { get; set; }
    public string FileId { get; set; } = "file-1";
    public long Version { get; set; }
    public Exception? FailNext { get; set; }

    private RemoteFileInfo Info => new(FileId, Version, DateTimeOffset.UnixEpoch);

    private void MaybeFail()
    {
        if (FailNext is { } e) { FailNext = null; throw e; }
    }

    public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct)
    {
        MaybeFail();
        return Task.FromResult(Json is null ? null : Info);
    }

    public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct)
    {
        MaybeFail();
        return Task.FromResult((Json!, Info));
    }

    public Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
    {
        MaybeFail();
        if (existing is null) FileId = "file-" + Guid.NewGuid().ToString("N")[..6];
        Json = json;
        Version++;
        return Task.FromResult(Info);
    }

    /// <summary>Другое устройство записало файл.</summary>
    public void WriteExternally(string json) { Json = json; Version++; }
}

internal sealed class FakeConnector(MemoryRemote remote) : IRemoteConnector
{
    public bool LoggedIn { get; set; } = true;
    public bool TokenStoreIsOsBacked { get; set; } = true;
    public bool Configured { get; set; } = true;
    public int Logins, InteractiveConnects, Persists;

    public void EnsureConfigured()
    {
        if (!Configured) throw new OAuthConfigException("OAuth client file not found — see docs/GOOGLE_SETUP.md.");
    }

    public Task LoginAsync(CancellationToken ct)
    {
        EnsureConfigured();
        Logins++;
        LoggedIn = true;
        return Task.CompletedTask;
    }

    public Task<IRemoteVaultStorage?> ConnectAsync(bool allowInteractive, CancellationToken ct)
    {
        EnsureConfigured();
        if (!LoggedIn)
        {
            if (!allowInteractive) return Task.FromResult<IRemoteVaultStorage?>(null);
            InteractiveConnects++;
            LoggedIn = true;
        }
        return Task.FromResult<IRemoteVaultStorage?>(remote);
    }

    public Task PersistPendingLoginAsync(CancellationToken ct) { Persists++; return Task.CompletedTask; }
}

internal sealed class TempDir : IDisposable
{
    public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "sanduq-cli-" + Guid.NewGuid().ToString("N"));
    public void Dispose()
    {
        try { Directory.Delete(Path, recursive: true); } catch (DirectoryNotFoundException) { }
    }
}
