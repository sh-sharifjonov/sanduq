using Sanduq.Core;
using Sanduq.Core.Crypto;
using Sanduq.Core.Model;
using Sanduq.Sync;

namespace Sanduq.Cli.Tests;

/// <summary>Команды CLI на временном каталоге и Drive в памяти — без сети и без настоящего входа в Google.</summary>
public sealed class CliAppTests : IDisposable
{
    private const string Pwd = "correct horse battery";
    private static readonly KdfParams FastKdf = new(KdfParams.MinOps, KdfParams.MinMem);

    private readonly TempDir _dirA = new(), _dirB = new();
    private readonly MemoryRemote _remote = new();
    private readonly FakeConnector _connector;

    public CliAppTests() => _connector = new FakeConnector(_remote);

    public void Dispose()
    {
        _dirA.Dispose();
        _dirB.Dispose();
    }

    private async Task<(int Code, ScriptedTerminal Term)> RunAsync(CliCommand command, string[] inputs, TempDir? dir = null,
        FakeConnector? connector = null)
    {
        var term = new ScriptedTerminal(inputs);
        var app = new CliApp(new CliContext(term, (dir ?? _dirA).Path, connector ?? _connector, new VaultSession(), Kdf: FastKdf));
        var code = await app.RunAsync(command, default);
        return (code, term);
    }

    private string LocalVaultPath(TempDir dir) => Path.Combine(dir.Path, FileLocalVaultStore.VaultFileName);

    private async Task InitNewAsync()
    {
        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd, Pwd]);
        Assert.True(code == CliApp.Ok, term.AllOutput);
    }

    // ---- init ----

    [Fact]
    public async Task Init_creates_local_vault_and_uploads_it()
    {
        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd, Pwd]);

        Assert.Equal(CliApp.Ok, code);
        Assert.True(File.Exists(LocalVaultPath(_dirA)));
        Assert.NotNull(_remote.Json);
        using var check = Vault.Open(_remote.Json!, Pwd);
        Assert.Equal(2, term.SecretPrompts.Count);
        Assert.DoesNotContain(Pwd, term.AllOutput);
        Assert.Equal(1, _connector.Persists);
        Assert.False((await new FileLocalVaultStore(_dirA.Path).ReadStateAsync(default)).Dirty);
    }

    [Fact]
    public async Task Init_signs_in_interactively_when_not_logged_in()
    {
        _connector.LoggedIn = false;
        await InitNewAsync();
        Assert.Equal(1, _connector.InteractiveConnects);
    }

    [Fact]
    public async Task Init_with_mismatched_passwords_creates_nothing()
    {
        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd, Pwd + "x"]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("не совпадают", term.AllOutput);
        Assert.False(File.Exists(LocalVaultPath(_dirA)));
        Assert.Null(_remote.Json);
    }

    [Fact]
    public async Task Init_refuses_empty_password()
    {
        var (code, _) = await RunAsync(new CliCommand.Init(), ["", ""]);
        Assert.Equal(CliApp.Failed, code);
        Assert.False(File.Exists(LocalVaultPath(_dirA)));
    }

    [Fact]
    public async Task Init_opens_existing_vault_from_drive()
    {
        using (var other = Vault.Create(Pwd, FastKdf))
        {
            other.Data.Add(new VaultEntry { Title = "from other device" });
            _remote.WriteExternally(other.Save());
        }

        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd]);
        Assert.Equal(CliApp.Ok, code);
        Assert.Single(term.SecretPrompts);
        Assert.Contains("записей — 1", term.AllOutput);
        using var local = Vault.Open(File.ReadAllText(LocalVaultPath(_dirA)), Pwd);
        Assert.Equal("from other device", Assert.Single(local.Data.Entries).Title);
    }

    [Fact]
    public async Task Init_existing_drive_vault_with_wrong_password_fails_cleanly()
    {
        using (var other = Vault.Create(Pwd, FastKdf)) _remote.WriteExternally(other.Save());
        var (code, term) = await RunAsync(new CliCommand.Init(), ["wrong"]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("Неверный мастер-пароль", term.AllOutput);
        Assert.False(File.Exists(LocalVaultPath(_dirA)));
    }

    [Fact]
    public async Task Init_refuses_when_local_vault_exists()
    {
        await InitNewAsync();
        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd, Pwd]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("уже есть", term.AllOutput);
    }

    [Fact]
    public async Task Missing_oauth_config_is_a_friendly_error()
    {
        _connector.Configured = false;
        var (code, term) = await RunAsync(new CliCommand.Init(), [Pwd, Pwd]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("GOOGLE_SETUP.md", term.AllOutput);
        Assert.Empty(term.SecretPrompts);   // до вопросов о пароле
    }

    [Fact]
    public async Task Init_keeps_local_vault_when_upload_fails()
    {
        var term = new ScriptedTerminal(Pwd, Pwd);
        // Первый GetInfo проходит (Drive пуст), ошибка — на синке после создания.
        var failing = new FailAfterRemote(_remote, failOnCall: 2);
        var app = new CliApp(new CliContext(term, _dirA.Path, new FakeConnectorFor(failing), new VaultSession(), Kdf: FastKdf));
        var code = await app.RunAsync(new CliCommand.Init(), default);

        Assert.Equal(CliApp.Failed, code);
        Assert.True(File.Exists(LocalVaultPath(_dirA)));
        Assert.Contains("sanduq sync", term.AllOutput);
        Assert.True((await new FileLocalVaultStore(_dirA.Path).ReadStateAsync(default)).Dirty);
    }

    // ---- add / list ----

    [Fact]
    public async Task Add_then_list_shows_entry_without_password()
    {
        await InitNewAsync();
        var (addCode, addTerm) = await RunAsync(new CliCommand.Add("Почта", "me@example.com", "https://mail.example.com"),
            [Pwd, "s3cr3t-entry-pass"]);
        Assert.Equal(CliApp.Ok, addCode);
        Assert.DoesNotContain("s3cr3t-entry-pass", addTerm.AllOutput);
        Assert.True((await new FileLocalVaultStore(_dirA.Path).ReadStateAsync(default)).Dirty);

        var (listCode, listTerm) = await RunAsync(new CliCommand.List(null), [Pwd]);
        Assert.Equal(CliApp.Ok, listCode);
        var output = listTerm.AllOutput;
        Assert.Contains("Почта", output);
        Assert.Contains("me@example.com", output);
        Assert.Contains("https://mail.example.com", output);
        Assert.DoesNotContain("s3cr3t-entry-pass", output);
        Assert.DoesNotContain(Pwd, output);

        using var local = Vault.Open(File.ReadAllText(LocalVaultPath(_dirA)), Pwd);
        Assert.Equal("s3cr3t-entry-pass", Assert.Single(local.Data.Entries).Password);
    }

    [Fact]
    public async Task Add_with_empty_password_generates_one_and_does_not_print_it()
    {
        await InitNewAsync();
        var (code, term) = await RunAsync(new CliCommand.Add("Bank", "", ""), [Pwd, ""]);
        Assert.Equal(CliApp.Ok, code);

        using var local = Vault.Open(File.ReadAllText(LocalVaultPath(_dirA)), Pwd);
        var password = Assert.Single(local.Data.Entries).Password;
        Assert.Equal(PasswordOptions.DefaultLength, password.Length);
        Assert.DoesNotContain(password, term.AllOutput);
        Assert.Contains("сгенерирован", term.AllOutput);
    }

    [Fact]
    public async Task List_filters_by_query()
    {
        await InitNewAsync();
        await RunAsync(new CliCommand.Add("Почта", "", ""), [Pwd, "a"]);
        await RunAsync(new CliCommand.Add("Банк", "", ""), [Pwd, "b"]);

        var (_, term) = await RunAsync(new CliCommand.List("банк"), [Pwd]);
        Assert.Contains(term.Out, l => l.Contains("Банк"));
        Assert.DoesNotContain(term.Out, l => l.Contains("Почта"));
        Assert.Contains("Записей: 1", term.AllOutput);
    }

    [Fact]
    public async Task List_with_wrong_password_fails()
    {
        await InitNewAsync();
        var (code, term) = await RunAsync(new CliCommand.List(null), ["nope"]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("Неверный мастер-пароль", term.AllOutput);
    }

    [Fact]
    public async Task List_without_local_vault_points_to_init()
    {
        var (code, term) = await RunAsync(new CliCommand.List(null), []);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("sanduq init", term.AllOutput);
        Assert.Empty(term.SecretPrompts);
    }

    [Fact]
    public async Task End_of_input_is_an_error_not_a_crash()
    {
        await InitNewAsync();
        var (code, term) = await RunAsync(new CliCommand.List(null), []);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("Ввод закончился", term.AllOutput);
    }

    // ---- sync ----

    [Fact]
    public async Task Sync_uploads_local_changes_then_is_up_to_date()
    {
        await InitNewAsync();
        await RunAsync(new CliCommand.Add("Почта", "", ""), [Pwd, "x"]);

        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd]);
        Assert.Equal(CliApp.Ok, code);
        Assert.Contains(SyncCliText(SyncStatus.Uploaded), term.AllOutput);
        using (var remote = Vault.Open(_remote.Json!, Pwd)) Assert.Single(remote.Data.Entries);

        (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd]);
        Assert.Equal(CliApp.Ok, code);
        Assert.Contains(SyncCliText(SyncStatus.UpToDate), term.AllOutput);
    }

    [Fact]
    public async Task Two_devices_merge_through_drive()
    {
        await InitNewAsync();
        var (code, _) = await RunAsync(new CliCommand.Init(), [Pwd], _dirB);   // B открывает из Drive
        Assert.Equal(CliApp.Ok, code);

        await RunAsync(new CliCommand.Add("from A", "", ""), [Pwd, "a"]);
        await RunAsync(new CliCommand.Add("from B", "", ""), [Pwd, "b"], _dirB);
        Assert.Equal(CliApp.Ok, (await RunAsync(new CliCommand.Sync(), [Pwd])).Code);
        var (codeB, termB) = await RunAsync(new CliCommand.Sync(), [Pwd], _dirB);
        Assert.Equal(CliApp.Ok, codeB);
        Assert.Contains(SyncCliText(SyncStatus.Merged), termB.AllOutput);
        Assert.Equal(CliApp.Ok, (await RunAsync(new CliCommand.Sync(), [Pwd])).Code);

        var (_, listA) = await RunAsync(new CliCommand.List(null), [Pwd]);
        Assert.Contains(listA.Out, l => l.Contains("from A"));
        Assert.Contains(listA.Out, l => l.Contains("from B"));
    }

    [Fact]
    public async Task Sync_asks_drive_password_when_changed_elsewhere()
    {
        await InitNewAsync();
        const string newPwd = "new password elsewhere";
        using (var other = Vault.Open(_remote.Json!, Pwd))
        {
            other.ChangePassword(newPwd, FastKdf);
            other.Data.Add(new VaultEntry { Title = "after change" });
            _remote.WriteExternally(other.Save());
        }

        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd, newPwd]);
        Assert.True(code == CliApp.Ok, term.AllOutput);
        Assert.Equal(2, term.SecretPrompts.Count);
        Assert.DoesNotContain(newPwd, term.AllOutput);

        // Локально теперь новый пароль.
        using var local = Vault.Open(File.ReadAllText(LocalVaultPath(_dirA)), newPwd);
        Assert.Equal("after change", Assert.Single(local.Data.Entries).Title);
    }

    [Fact]
    public async Task Sync_with_wrong_drive_password_changes_nothing()
    {
        await InitNewAsync();
        using (var other = Vault.Open(_remote.Json!, Pwd))
        {
            other.ChangePassword("elsewhere", FastKdf);
            _remote.WriteExternally(other.Save());
        }
        var before = File.ReadAllText(LocalVaultPath(_dirA));
        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd, "wrong", "wrong", "wrong"]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains(SyncCliText(SyncStatus.WrongPassword), term.AllOutput);
        Assert.Equal(before, File.ReadAllText(LocalVaultPath(_dirA)));
    }

    [Theory]
    [InlineData("y", CliApp.Ok)]
    [InlineData("n", CliApp.Failed)]
    [InlineData("", CliApp.Failed)]
    public async Task Sync_asks_before_recreating_missing_drive_file(string answer, int expected)
    {
        await InitNewAsync();
        _remote.Json = null;   // файл удалили в Drive

        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd, answer]);
        Assert.Equal(expected, code);
        Assert.Single(term.Prompts);
        Assert.Equal(expected == CliApp.Ok, _remote.Json is not null);
    }

    [Theory]
    [InlineData(RemoteErrorKind.Transient, "Drive недоступен")]
    [InlineData(RemoteErrorKind.Unauthorized, "sanduq login")]
    [InlineData(RemoteErrorKind.Forbidden, "отозван")]
    public async Task Sync_reports_remote_errors(RemoteErrorKind kind, string expected)
    {
        await InitNewAsync();
        await RunAsync(new CliCommand.Add("x", "", ""), [Pwd, "x"]);
        _remote.FailNext = new RemoteStorageException(kind, "test");

        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains(expected, term.AllOutput);
        Assert.True((await new FileLocalVaultStore(_dirA.Path).ReadStateAsync(default)).Dirty);
    }

    [Fact]
    public async Task Sync_without_login_points_to_login()
    {
        await InitNewAsync();
        _connector.LoggedIn = false;
        var (code, term) = await RunAsync(new CliCommand.Sync(), [Pwd]);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("sanduq login", term.AllOutput);
        Assert.Equal(0, _connector.InteractiveConnects);
    }

    [Fact]
    public async Task Sync_without_local_vault_points_to_init()
    {
        var (code, term) = await RunAsync(new CliCommand.Sync(), []);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("sanduq init", term.AllOutput);
    }

    // ---- login ----

    [Fact]
    public async Task Login_signs_in_and_reports_drive_state()
    {
        var (code, term) = await RunAsync(new CliCommand.Login(), []);
        Assert.Equal(CliApp.Ok, code);
        Assert.Equal(1, _connector.Logins);
        Assert.Contains("хранилища пока нет", term.AllOutput);
    }

    [Fact]
    public async Task Login_with_fallback_token_store_needs_local_vault()
    {
        _connector.TokenStoreIsOsBacked = false;
        var (code, term) = await RunAsync(new CliCommand.Login(), []);
        Assert.Equal(CliApp.Failed, code);
        Assert.Contains("sanduq init", term.AllOutput);
        Assert.Equal(0, _connector.Logins);

        await InitNewAsync();
        (code, term) = await RunAsync(new CliCommand.Login(), [Pwd]);
        Assert.Equal(CliApp.Ok, code);
        Assert.Single(term.SecretPrompts);
        Assert.Contains("найдено хранилище", term.AllOutput);
    }

    private static string SyncCliText(SyncStatus status) => CliApp.Describe(status);

    /// <summary>Пропускает первые вызовы, затем отвечает временной ошибкой.</summary>
    private sealed class FailAfterRemote(IRemoteVaultStorage inner, int failOnCall) : IRemoteVaultStorage
    {
        private int _calls;
        private void Count()
        {
            if (++_calls >= failOnCall) throw new RemoteStorageException(RemoteErrorKind.Transient, "test");
        }
        public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct) { Count(); return inner.GetInfoAsync(ct); }
        public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct) { Count(); return inner.DownloadAsync(ct); }
        public Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct)
        { Count(); return inner.UploadAsync(json, existing, ct); }
    }

    private sealed class FakeConnectorFor(IRemoteVaultStorage remote) : IRemoteConnector
    {
        public bool TokenStoreIsOsBacked => true;
        public void EnsureConfigured() { }
        public Task LoginAsync(CancellationToken ct) => Task.CompletedTask;
        public Task<IRemoteVaultStorage?> ConnectAsync(bool allowInteractive, CancellationToken ct) =>
            Task.FromResult<IRemoteVaultStorage?>(remote);
        public Task PersistPendingLoginAsync(CancellationToken ct) => Task.CompletedTask;
    }
}
