namespace Sanduq.Cli;

/// <summary>Разобранная команда. Пароли сюда не попадают: они только вводятся с консоли без эха.</summary>
internal abstract record CliCommand
{
    public sealed record Help : CliCommand;
    public sealed record Login : CliCommand;
    public sealed record Init : CliCommand;
    public sealed record List(string? Query) : CliCommand;
    public sealed record Add(string Title, string Username, string Url) : CliCommand;
    public sealed record Sync : CliCommand;
}

/// <summary>Ошибка в аргументах: сообщение + подсказка, код выхода 2.</summary>
internal sealed class UsageException(string message) : Exception(message);

internal static class CliArgs
{
    public const string Usage = """
        Sanduq CLI — ручная проверка синхронизации с Google Drive.

        Использование:
          sanduq login                 войти в Google (браузер, scope drive.appdata)
          sanduq init                  создать хранилище или открыть существующее из Drive
          sanduq list [запрос]         показать записи (без паролей), с поиском
          sanduq add <название> [--username <логин>] [--url <адрес>]
                                       добавить запись (пароль записи вводится без эха)
          sanduq sync                  синхронизировать с Drive
          sanduq help                  эта справка

        Мастер-пароль и пароли записей никогда не передаются аргументами — только ввод с консоли.
        """;

    /// <summary>Флаги, которыми нельзя передавать секреты: отказ с объяснением вместо «неизвестный флаг».</summary>
    private static readonly string[] SecretFlags = ["--password", "--master-password", "-p", "--pass", "--pwd"];

    public static CliCommand Parse(IReadOnlyList<string> args)
    {
        if (args.Count == 0) return new CliCommand.Help();
        var rest = args.Skip(1).ToList();
        foreach (var arg in rest)
        {
            var name = arg.Split('=', 2)[0];
            if (SecretFlags.Contains(name, StringComparer.OrdinalIgnoreCase))
                throw new UsageException("Пароли не передаются аргументами командной строки — программа спросит их сама.");
        }

        switch (args[0])
        {
            case "help" or "--help" or "-h" or "/?":
                return new CliCommand.Help();
            case "login":
                NoArguments(rest, "login");
                return new CliCommand.Login();
            case "init":
                NoArguments(rest, "init");
                return new CliCommand.Init();
            case "sync":
                NoArguments(rest, "sync");
                return new CliCommand.Sync();
            case "list":
                RejectFlags(rest, "list");
                if (rest.Count > 1) throw new UsageException("list: ожидается не больше одного запроса (возьмите его в кавычки).");
                return new CliCommand.List(rest.Count == 1 ? rest[0] : null);
            case "add":
                return ParseAdd(rest);
            default:
                throw new UsageException($"Неизвестная команда: {args[0]}");
        }
    }

    private static CliCommand.Add ParseAdd(List<string> rest)
    {
        string? title = null, username = null, url = null;
        for (var i = 0; i < rest.Count; i++)
        {
            var arg = rest[i];
            if (arg.StartsWith('-'))
            {
                var (name, inline) = arg.Split('=', 2) is [var n, var v] ? (n, v) : (arg, null);
                string Value()
                {
                    if (inline is not null) return inline;
                    if (i + 1 >= rest.Count) throw new UsageException($"add: после {name} нужно значение.");
                    return rest[++i];
                }
                switch (name)
                {
                    case "--username" or "-u": username = Once(username, Value(), name); break;
                    case "--url": url = Once(url, Value(), name); break;
                    default: throw new UsageException($"add: неизвестный флаг {name}");
                }
            }
            else
            {
                title = title is null ? arg : throw new UsageException("add: название одно (возьмите его в кавычки).");
            }
        }
        if (string.IsNullOrWhiteSpace(title)) throw new UsageException("add: укажите название записи.");
        return new CliCommand.Add(title.Trim(), username ?? "", url ?? "");
    }

    private static string Once(string? current, string value, string name) =>
        current is null ? value : throw new UsageException($"add: {name} указан дважды.");

    private static void NoArguments(List<string> rest, string command)
    {
        if (rest.Count > 0) throw new UsageException($"{command}: лишние аргументы: {string.Join(' ', rest)}");
    }

    private static void RejectFlags(List<string> rest, string command)
    {
        var flag = rest.FirstOrDefault(a => a.StartsWith("--", StringComparison.Ordinal));
        if (flag is not null) throw new UsageException($"{command}: неизвестный флаг {flag}");
    }
}
