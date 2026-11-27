using System.Text;

namespace Sanduq.Cli;

/// <summary>Ввод-вывод CLI. Секреты читаются только через <see cref="ReadSecret"/> и никуда не печатаются.</summary>
internal interface ITerminal
{
    void WriteLine(string text = "");
    void WriteError(string text);
    /// <summary>Строка ввода; <c>null</c> — конец ввода.</summary>
    string? ReadLine(string prompt);
    /// <summary>Ввод без эха; <c>null</c> — конец ввода.</summary>
    string? ReadSecret(string prompt);
}

/// <summary>Системная консоль. Без эха — <see cref="Console.ReadKey(bool)"/>; если stdin перенаправлен — строка из stdin.</summary>
internal sealed class ConsoleTerminal : ITerminal
{
    public void WriteLine(string text = "") => Console.Out.WriteLine(text);

    public void WriteError(string text) => Console.Error.WriteLine(text);

    public string? ReadLine(string prompt)
    {
        Console.Error.Write(prompt);
        return Console.In.ReadLine();
    }

    public string? ReadSecret(string prompt)
    {
        Console.Error.Write(prompt);   // подсказки — в stderr, чтобы stdout оставался чистым выводом команды
        if (Console.IsInputRedirected) return Console.In.ReadLine();

        var buffer = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            switch (key.Key)
            {
                case ConsoleKey.Enter:
                    Console.Error.WriteLine();
                    var result = buffer.ToString();
                    buffer.Clear();
                    return result;
                case ConsoleKey.Backspace:
                    if (buffer.Length > 0) buffer.Length--;
                    break;
                case ConsoleKey.Escape:
                    buffer.Clear();
                    break;
                default:
                    if (key.KeyChar != '\0' && !char.IsControl(key.KeyChar)) buffer.Append(key.KeyChar);
                    break;
            }
        }
    }
}
