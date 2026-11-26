using Sanduq.Core;
using Sanduq.Core.Crypto;
using Sanduq.Core.Model;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.Cli;

/// <summary>Текущее открытое хранилище процесса — его видит запасной <c>VaultKeySecretStore</c>.</summary>
internal sealed class VaultSession
{
    public Vault? Current { get; set; }
}

/// <summary>Зависимости команд: всё внешнее (консоль, каталог, Drive) подменяется в тестах.</summary>
internal sealed record CliContext(
    ITerminal Terminal,
    string DataDir,
    IRemoteConnector Remote,
    VaultSession Session,
    Action<string>? ProtectNewFile = null,
    KdfParams? Kdf = null);

/// <summary>
/// Команды <c>login</c>, <c>init</c>, <c>list</c>, <c>add</c>, <c>sync</c>. Коды выхода: 0 — успех,
/// 1 — ошибка, 2 — неверные аргументы, 130 — отменено. Пароли не печатаются никогда.
/// </summary>
internal sealed class CliApp(CliContext ctx)
{
    public const int Ok = 0, Failed = 1, BadUsage = 2, Cancelled = 130;
    private const string SetupHint = "см. docs/GOOGLE_SETUP.md";

    private ITerminal T => ctx.Terminal;
    private readonly FileLocalVaultStore _local = new(ctx.DataDir, ctx.ProtectNewFile);

    public async Task<int> RunAsync(CliCommand command, CancellationToken ct)
    {
        try
        {
            return command switch
            {
                CliCommand.Help => Help(),
                CliCommand.Login => await LoginAsync(ct),
                CliCommand.Init => await InitAsync(ct),
                CliCommand.List list => await ListAsync(list, ct),
                CliCommand.Add add => await AddAsync(add, ct),
                CliCommand.Sync => await SyncAsync(ct),
                _ => throw new UsageException("Неизвестная команда."),
            };
        }
        catch (UsageException e) { return Fail(e.Message, BadUsage); }
        catch (EndOfInputException) { return Fail("Ввод закончился раньше, чем ожидалось."); }
        catch (OAuthConfigException e) { return Fail($"Google OAuth не настроен. {e.Message}"); }
        catch (WrongPasswordException) { return Fail("Неверный мастер-пароль."); }
        catch (VaultFormatException e) { return Fail($"Файл хранилища не читается: {e.Message}"); }
        catch (SecretStoreException e) { return Fail($"Хранилище секретов ОС: {e.Message}"); }
        catch (RemoteStorageException e) { return Fail(RemoteMessage(e.Kind)); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { return Fail("Отменено.", Cancelled); }
        finally
        {
            ctx.Session.Current?.Dispose();
            ctx.Session.Current = null;
        }
    }

    private int Help()
    {
        T.WriteLine(CliArgs.Usage);
        return Ok;
    }

    // ---- login ----

    private async Task<int> LoginAsync(CancellationToken ct)
    {
        ctx.Remote.EnsureConfigured();
        if (!ctx.Remote.TokenStoreIsOsBacked)
        {
            // Токен будет зашифрован vault key — нужно открытое хранилище.
            if (await _local.ReadVaultAsync(ct) is null)
                return Fail("Хранилища секретов ОС нет (Secret Service): токен Google шифруется ключом хранилища. " +
                            "Выполните `sanduq init` — он сам выполнит вход.");
            if (await OpenLocalAsync(ct) is null) return Failed;
        }
        T.WriteLine("Открываю браузер для входа в Google (доступ только к скрытой папке приложения в Drive)…");
        await ctx.Remote.LoginAsync(ct);
        var remote = await ctx.Remote.ConnectAsync(allowInteractive: false, ct)
            ?? throw new RemoteStorageException(RemoteErrorKind.Unauthorized, "Login did not persist.");
        var info = await remote.GetInfoAsync(ct);
        T.WriteLine("Вход выполнен.");
        T.WriteLine(info is null
            ? "В Drive хранилища пока нет — `sanduq init` создаст его."
            : $"В Drive найдено хранилище (версия {info.Version}, изменено {info.ModifiedTime:yyyy-MM-dd HH:mm} UTC).");
        return Ok;
    }

    // ---- init ----

    private async Task<int> InitAsync(CancellationToken ct)
    {
        if (await _local.ReadVaultAsync(ct) is not null)
            return Fail($"Локальное хранилище уже есть: {_local.VaultPath}. Используйте `sanduq sync`.");
        ctx.Remote.EnsureConfigured();

        var remote = await ctx.Remote.ConnectAsync(allowInteractive: true, ct)
            ?? throw new RemoteStorageException(RemoteErrorKind.Unauthorized, "No Google sign-in.");
        var engine = new SyncEngine(remote, _local);

        if (await remote.GetInfoAsync(ct) is not null)
        {
            T.WriteLine("В Drive найдено хранилище — открываю его на этом устройстве.");
            var password = T.ReadSecret("Мастер-пароль: ") ?? throw Eof();
            var vault = await engine.OpenRemoteAsync(password, ct)
                ?? throw new RemoteStorageException(RemoteErrorKind.Transient, "vault.sanduq disappeared from Drive.");
            ctx.Session.Current = vault;
            await ctx.Remote.PersistPendingLoginAsync(ct);
            T.WriteLine($"Хранилище открыто: записей — {vault.Data.Entries.Count}. Локальная копия: {_local.VaultPath}");
            return Ok;
        }

        T.WriteLine("В Drive хранилища нет — создаю новое.");
        var first = T.ReadSecret("Новый мастер-пароль: ") ?? throw Eof();
        if (string.IsNullOrEmpty(first)) return Fail("Мастер-пароль не может быть пустым.");
        var second = T.ReadSecret("Повторите мастер-пароль: ") ?? throw Eof();
        if (!string.Equals(first, second, StringComparison.Ordinal)) return Fail("Пароли не совпадают.");

        var created = Vault.Create(first, ctx.Kdf);
        ctx.Session.Current = created;
        await engine.SaveLocalAsync(created, ct);
        await ctx.Remote.PersistPendingLoginAsync(ct);
        var result = await engine.SyncAsync(created, ct);
        if (result.Status != SyncStatus.Uploaded)
            return Fail($"Хранилище создано локально ({_local.VaultPath}), но загрузить в Drive не удалось: " +
                        $"{Describe(result.Status)} Повторите `sanduq sync`.");
        T.WriteLine($"Хранилище создано и загружено в Drive. Локальная копия: {_local.VaultPath}");
        return Ok;
    }

    // ---- list ----

    private async Task<int> ListAsync(CliCommand.List command, CancellationToken ct)
    {
        var vault = await OpenLocalAsync(ct);
        if (vault is null) return Failed;
        var entries = vault.Data.Search(command.Query);
        foreach (var entry in entries)
        {
            var folder = string.Join('/', vault.Data.PathOf(entry.FolderId).Select(f => f.Name));
            // Только несекретные поля: пароль и заметки не выводятся (SECURITY.md).
            var parts = new List<string> { entry.Title };
            if (entry.Username.Length > 0) parts.Add(entry.Username);
            if (entry.Url.Length > 0) parts.Add(entry.Url);
            if (folder.Length > 0) parts.Add($"[{folder}]");
            T.WriteLine($"{entry.Id[..8]}  {string.Join("  ", parts)}");
        }
        T.WriteLine($"Записей: {entries.Count}");
        return Ok;
    }

    // ---- add ----

    private async Task<int> AddAsync(CliCommand.Add command, CancellationToken ct)
    {
        var vault = await OpenLocalAsync(ct);
        if (vault is null) return Failed;

        var password = T.ReadSecret("Пароль записи (пусто — сгенерировать): ") ?? throw Eof();
        var generated = password.Length == 0;
        if (generated) password = PasswordGenerator.Generate();

        var entry = vault.Data.Add(new VaultEntry
        {
            Title = command.Title, Username = command.Username, Url = command.Url, Password = password,
        });
        var engine = new SyncEngine(NoRemote.Instance, _local);
        await engine.SaveLocalAsync(vault, ct);
        T.WriteLine($"Запись добавлена: {entry.Id[..8]}  {entry.Title}" +
                    (generated ? $" (пароль сгенерирован, {PasswordOptions.DefaultLength} символов; не показывается)" : ""));
        T.WriteLine("Сохранено локально. Загрузить в Drive: `sanduq sync`.");
        return Ok;
    }

    // ---- sync ----

    private async Task<int> SyncAsync(CancellationToken ct)
    {
        if (await _local.ReadVaultAsync(ct) is not null) ctx.Remote.EnsureConfigured();
        var vault = await OpenLocalAsync(ct);
        if (vault is null) return Failed;
        var remote = await ctx.Remote.ConnectAsync(allowInteractive: false, ct);
        if (remote is null) return Fail("Нет входа в Google: выполните `sanduq login`.");

        var engine = new SyncEngine(remote, _local);
        var result = await engine.SyncAsync(vault, ct);
        for (var attempt = 0; attempt < 3; attempt++)
        {
            if (result.Status == SyncStatus.NeedsPassword)
            {
                T.WriteLine("Мастер-пароль сменили на другом устройстве (или в Drive другое хранилище).");
                var remotePassword = T.ReadSecret("Мастер-пароль хранилища в Drive: ") ?? throw Eof();
                result = await engine.MergeWithPasswordAsync(vault, result.RemoteJson!, remotePassword, ct);
            }
            else if (result.Status == SyncStatus.RemoteMissing)
            {
                T.WriteLine("Файл хранилища пропал из Drive (удалён или вход в другой аккаунт Google).");
                var answer = T.ReadLine("Загрузить локальную копию в Drive заново? [y/N] ");
                if (answer?.Trim().ToLowerInvariant() is not ("y" or "yes" or "д" or "да"))
                    return Fail("Синхронизация отменена: Drive не изменён.");
                result = await engine.RecreateRemoteAsync(vault, ct);
            }
            else break;
        }

        if (result.IsSuccess)
        {
            T.WriteLine($"{Describe(result.Status)} Записей: {vault.Data.Entries.Count}.");
            return Ok;
        }
        return Fail(Describe(result.Status) +
                    (result.RetryAfter is { } retry ? $" Повторите через {retry.TotalSeconds:0} с." : ""));
    }

    // ---- общее ----

    /// <summary>Открыть локальную копию паролем; <c>null</c> — её нет (сообщение уже выведено).</summary>
    private async Task<Vault?> OpenLocalAsync(CancellationToken ct)
    {
        var json = await _local.ReadVaultAsync(ct);
        if (json is null)
        {
            Fail($"Локального хранилища нет ({_local.VaultPath}). Выполните `sanduq init`.");
            return null;
        }
        var password = T.ReadSecret("Мастер-пароль: ") ?? throw Eof();
        var vault = Vault.Open(json, password);
        ctx.Session.Current = vault;
        return vault;
    }

    internal static string Describe(SyncStatus status) => status switch
    {
        SyncStatus.UpToDate => "Всё синхронизировано.",
        SyncStatus.Uploaded => "Изменения загружены в Drive.",
        SyncStatus.Merged => "Изменения из Drive слиты с локальными и загружены.",
        SyncStatus.NeedsPassword => "Нужен мастер-пароль хранилища в Drive.",
        SyncStatus.WrongPassword => "Пароль не подошёл к хранилищу в Drive. Ничего не изменено.",
        SyncStatus.DifferentVault => "В этом аккаунте Google другое хранилище. Ничего не изменено.",
        SyncStatus.RemoteMissing => "Файла хранилища в Drive больше нет.",
        SyncStatus.Offline => "Drive недоступен (нет сети / ошибка сервера). Локальные правки сохранены.",
        SyncStatus.AuthRequired => "Нужен вход в Google: выполните `sanduq login`.",
        SyncStatus.AccessRevoked => "Доступ к Drive отозван: выполните `sanduq login`.",
        SyncStatus.RemoteCorrupted => "Файл в Drive повреждён — Drive не перезаписан. Восстановите его из ревизии Drive.",
        SyncStatus.UpdateRequired => "Файл в Drive записан более новой версией Sanduq — обновите приложение.",
        _ => status.ToString(),
    };

    private static string RemoteMessage(RemoteErrorKind kind) => kind switch
    {
        RemoteErrorKind.Unauthorized => Describe(SyncStatus.AuthRequired),
        RemoteErrorKind.Forbidden => Describe(SyncStatus.AccessRevoked),
        _ => "Drive недоступен (нет сети / ошибка сервера). Попробуйте позже.",
    };

    private int Fail(string message, int code = Failed)
    {
        T.WriteError(message);
        return code;
    }

    private static EndOfInputException Eof() => new();

    private sealed class EndOfInputException() : Exception("Input ended unexpectedly.");

    /// <summary>Для локального сохранения (<c>add</c>): движку нужен remote, но в сеть он не ходит.</summary>
    private sealed class NoRemote : IRemoteVaultStorage
    {
        public static readonly NoRemote Instance = new();
        public Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct) => throw new InvalidOperationException();
        public Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct) => throw new InvalidOperationException();
        public Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct) =>
            throw new InvalidOperationException();
    }
}
