namespace Sanduq.Sync.Tests;

public sealed class FileLocalVaultStoreTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "sanduq-test-" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(_dir)) Directory.Delete(_dir, recursive: true);
    }

    private string[] FilesInDir() => Directory.GetFiles(_dir).Select(Path.GetFileName).Order().ToArray()!;

    [Fact]
    public async Task Missing_Files_GiveNullAndDefaultState_EvenWithoutDirectory()
    {
        var store = new FileLocalVaultStore(_dir);
        Assert.Null(await store.ReadVaultAsync(default));
        Assert.Equal(SyncState.Empty, await store.ReadStateAsync(default));
    }

    [Fact]
    public async Task Vault_RoundTrip_CreatesDirectory_OverwritesAndLeavesNoTmp()
    {
        var store = new FileLocalVaultStore(_dir);
        await store.WriteVaultAsync("{\"v\":\"первый\"}", default);
        await store.WriteVaultAsync("{\"v\":\"второй\"}", default);

        Assert.Equal("{\"v\":\"второй\"}", await store.ReadVaultAsync(default));
        Assert.Equal(["vault.sanduq"], FilesInDir());
        Assert.Equal(Path.Combine(_dir, "vault.sanduq"), store.VaultPath);
        var bytes = await File.ReadAllBytesAsync(store.VaultPath);
        Assert.NotEqual(0xEF, bytes[0]);   // UTF-8 без BOM
    }

    [Fact]
    public async Task State_RoundTrip_AsDocumentedJson()
    {
        var store = new FileLocalVaultStore(_dir);
        var state = new SyncState("1AbC", 42, DateTimeOffset.Parse("2026-11-26T09:00:00Z"), Dirty: true);
        await store.WriteStateAsync(state, default);

        Assert.Equal(state, await store.ReadStateAsync(default));
        var json = System.Text.Json.Nodes.JsonNode.Parse(await File.ReadAllTextAsync(store.StatePath))!;
        Assert.Equal("1AbC", json["remoteFileId"]!.GetValue<string>());
        Assert.Equal(42, json["lastSyncedVersion"]!.GetValue<long>());
        Assert.True(json["dirty"]!.GetValue<bool>());
        Assert.NotNull(json["lastSyncedAt"]);

        await store.WriteStateAsync(SyncState.Empty, default);
        Assert.Equal(SyncState.Empty, await store.ReadStateAsync(default));
    }

    [Theory]
    [InlineData("")]
    [InlineData("{broken")]
    [InlineData("null")]
    public async Task CorruptState_FallsBackToDefault(string content)
    {
        Directory.CreateDirectory(_dir);
        await File.WriteAllTextAsync(Path.Combine(_dir, FileLocalVaultStore.StateFileName), content);
        Assert.Equal(SyncState.Empty, await new FileLocalVaultStore(_dir).ReadStateAsync(default));
    }

    [Fact]
    public async Task LeftoverTmp_FromInterruptedWrite_DoesNotBreakReadOrWrite()
    {
        var store = new FileLocalVaultStore(_dir);
        await store.WriteVaultAsync("good", default);
        await File.WriteAllTextAsync(Path.Combine(_dir, "vault.sanduq.deadbeef.tmp"), "half-writ");
        await File.WriteAllTextAsync(Path.Combine(_dir, "sync-state.json.deadbeef.tmp"), "{\"dirty\":");

        Assert.Equal("good", await store.ReadVaultAsync(default));
        Assert.Equal(SyncState.Empty, await store.ReadStateAsync(default));
        await store.WriteVaultAsync("newer", default);
        Assert.Equal("newer", await store.ReadVaultAsync(default));
    }

    [Fact]
    public async Task WriteFailingMidway_KeepsPreviousFile_AndRemovesTmp()
    {
        await new FileLocalVaultStore(_dir).WriteVaultAsync("old", default);
        var failing = new FileLocalVaultStore(_dir, _ => throw new IOException("disk full"));

        await Assert.ThrowsAsync<IOException>(() => failing.WriteVaultAsync("new", default));

        Assert.Equal("old", await failing.ReadVaultAsync(default));
        Assert.Equal(["vault.sanduq"], FilesInDir());
    }

    [Fact]
    public async Task CancelledWrite_KeepsPreviousFile()
    {
        var store = new FileLocalVaultStore(_dir);
        await store.WriteVaultAsync("old", default);
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => store.WriteVaultAsync("new", cts.Token));
        Assert.Equal("old", await store.ReadVaultAsync(default));
        Assert.Equal(["vault.sanduq"], FilesInDir());
    }

    [Fact]
    public async Task ProtectHook_GetsEachNewTmpFile_InSameDirectory_BeforeRename()
    {
        var seen = new List<string>();
        var store = new FileLocalVaultStore(_dir, p => { Assert.True(File.Exists(p)); seen.Add(p); });

        await store.WriteVaultAsync("x", default);
        await store.WriteStateAsync(SyncState.Empty, default);

        Assert.Equal(2, seen.Count);
        Assert.All(seen, p => Assert.Equal(_dir, Path.GetDirectoryName(p)));
        Assert.All(seen, p => Assert.EndsWith(".tmp", p));
        Assert.All(seen, p => Assert.False(File.Exists(p)));   // переименованы
    }

    [SkippableFact]
    public async Task UnixHook_0600_SurvivesRename()
    {
        Skip.If(OperatingSystem.IsWindows(), "Unix permissions; Windows relies on the user profile ACL.");
        // Так Sanduq.Platform передаёт хук на Unix.
        var store = new FileLocalVaultStore(_dir, p =>
        {
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(p, UnixFileMode.UserRead | UnixFileMode.UserWrite);
        });

        await store.WriteVaultAsync("x", default);
        await store.WriteStateAsync(SyncState.Empty, default);

        if (!OperatingSystem.IsWindows())
        {
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(store.VaultPath));
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(store.StatePath));
        }
    }

    [Fact]
    public async Task WorksWithSyncEngine_EndToEnd()
    {
        var drive = new FakeRemoteStorage();
        var store = new FileLocalVaultStore(_dir);
        using var vault = Core.Vault.Create("пароль", TestSupport.FastKdf);
        vault.Data.Add(new Core.Model.VaultEntry { Title = "Mail" });
        var engine = new SyncEngine(drive, store);
        await engine.SaveLocalAsync(vault);
        Assert.True((await store.ReadStateAsync(default)).Dirty);

        Assert.Equal(SyncStatus.Uploaded, (await engine.SyncAsync(vault)).Status);

        var state = await new FileLocalVaultStore(_dir).ReadStateAsync(default);
        Assert.Equal((drive.FileId, (long?)drive.Version, false), (state.RemoteFileId, state.LastSyncedVersion, state.Dirty));
        using var reopened = Core.Vault.Open((await store.ReadVaultAsync(default))!, "пароль");
        Assert.Equal("Mail", Assert.Single(reopened.Data.Entries).Title);
    }
}
