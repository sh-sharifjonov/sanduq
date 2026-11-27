using System.Text;
using Sanduq.Cli;
using Sanduq.Platform;
using Sanduq.Sync;

// Sanduq CLI — ручная проверка M2 (README.md рядом). Пароли — только ввод без эха, не аргументы.
Console.OutputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
var terminal = new ConsoleTerminal();

CliCommand command;
try { command = CliArgs.Parse(args); }
catch (UsageException e)
{
    terminal.WriteError(e.Message);
    terminal.WriteError("Справка: sanduq help");
    return CliApp.BadUsage;
}
if (command is CliCommand.Help)
{
    terminal.WriteLine(CliArgs.Usage);
    return CliApp.Ok;
}

using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

var session = new VaultSession();
PlatformServices platform;
try { platform = PlatformServices.Create(() => session.Current); }
catch (Exception e) when (e is PlatformNotSupportedException or IOException or UnauthorizedAccessException)
{
    terminal.WriteError($"Не удалось подготовить каталоги приложения: {e.Message}");
    return CliApp.Failed;
}

using (platform)
{
    using var connector = new GoogleConnector(
        Path.Combine(AppContext.BaseDirectory, GoogleAuth.ClientSecretsFileName), platform.SecretStore);
    var app = new CliApp(new CliContext(terminal, platform.Paths.DataDir, connector, session,
        platform.Files.NewFileProtector));
    return await app.RunAsync(command, cts.Token);
}
